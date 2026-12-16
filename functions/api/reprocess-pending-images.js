import {
  authorizeRequest, json, restHeaders, loadNetworkConfigs,
  isValidStoredImage, fetchChannelPosts, uploadTelegramImage
} from "../_utils/telegram.js";
import { resolvePendingOfferImage } from "../_utils/offer-images.js";

const MAX_BATCH = 5;
const MAX_SUBREQUESTS = 29;
const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function isTelegramPhoto(value) {
  try { return /^cdn\d*\.telesco\.pe$/i.test(new URL(String(value || "")).hostname); } catch { return false; }
}
function isFallbackImage(value) {
  if (isTelegramPhoto(value)) return false;
  if (/t3\.gstatic\.com\/faviconV2/i.test(String(value || ""))) return false;
  return !isValidStoredImage(value) || /(?:ofertasincriveis\.deab\.com\.br\/logo\.png|google\.com\/s2\/favicons|\.ico(?:$|[?#])|favicon(?!V2)|brandmark|placeholder|no[-_]?image|image[-_]?not[-_]?available|(?:^|[\/_-])(?:16|24|32|48|64|96|128)x(?:16|24|32|48|64|96|128)(?:[\/_?.-]|$)|(?:^|[?&])(?:sz|size|width|height|w|h)=(?:[1-9]?[0-9]|1[0-7][0-9])(?:&|$))/i.test(String(value || ""));
}
function getDomain(value) {
  try {
    const raw = String(value || "").trim();
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw);
    return url.protocol === "https:" && url.hostname.includes(".") ? url.hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch { return ""; }
}
async function getRows(auth, table, select, filters, limit = 100, budget) {
  const url = new URL(auth.baseUrl + "/rest/v1/" + table);
  url.searchParams.set("select", select);
  Object.entries(filters).forEach(([key, value]) => url.searchParams.set(key, value));
  url.searchParams.set("limit", String(limit));
  const request = budget?.fetch ? budget.fetch.bind(budget) : fetch;
  const response = await request(url, { headers: restHeaders(auth, "afiliados"), signal: AbortSignal.timeout(2500) });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 240);
    throw new Error("Falha ao consultar " + table + " (" + response.status + ")" + (detail ? ": " + detail : "") + ".");
  }
  const rows = await response.json();
  return Array.isArray(rows) ? rows : [];
}
async function patchOffer(auth, row, imageUrl, imageType, budget) {
  const endpoint = new URL(auth.baseUrl + "/rest/v1/ofertas");
  endpoint.searchParams.set("id", "eq." + row.id);
  endpoint.searchParams.set("imagem_url", row.imagem_url ? "eq." + row.imagem_url : "is.null");
  const response = await budget.fetch(endpoint, {
    method: "PATCH", headers: restHeaders(auth, "afiliados", { Prefer: "return=minimal" }),
    body: JSON.stringify({ imagem_url: imageUrl, imagem_origem: imageType || row.imagem_origem || "logo_anunciante", atualizado_em: new Date().toISOString() }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error("Falha ao atualizar oferta " + row.id + " (" + response.status + ").");
}
async function loadAdvertiserDomains(auth, budget) {
  const domains = new Map();
  try {
    const rows = await getRows(auth, "anunciantes_lomadee", "nome,dominio,ativo", { ativo: "eq.true" }, 5000, budget);
    rows.forEach(row => { const domain = getDomain(row.dominio); if (domain && row.nome) domains.set(normalize(row.nome), domain); });
  } catch { /* usa o logo da rede quando não houver cadastro Lomadee */ }
  try {
    const rows = await getRows(auth, "anunciantes_awin", "nome,display_url,dominios_validos,ativo", { ativo: "eq.true" }, 5000, budget);
    rows.forEach(row => {
      const values = [row.display_url, ...(Array.isArray(row.dominios_validos) ? row.dominios_validos : [])];
      const domain = values.map(getDomain).find(Boolean);
      if (domain && row.nome) domains.set(normalize(row.nome), domain);
    });
  } catch { /* a tabela Awin pode não estar configurada neste ambiente */ }
  return domains;
}
async function telegramPhotoForOffer(auth, row, queueRows) {
  const source = [queueRows.find(item => item.texto_bruto)?.texto_bruto, row.origem_chave].filter(Boolean).join(" ");
  const match = source.match(/(?:\[Fonte:\s*Telegram\s+@|(?:https?:\/\/)?t\.me\/|@)([a-z0-9_]{5,32})\/(\d+)/i);
  if (!match) return "";
  const username = match[1].toLowerCase(), postId = Number(match[2]);
  let imageUrl = "";
  try {
    const posts = await fetchChannelPosts(username, postId + 1);
    imageUrl = posts.find(item => item.id === postId)?.imageUrl || "";
  } catch { /* tenta a URL direta do post */ }
  if (!imageUrl) {
    try {
      const response = await fetch("https://t.me/" + username + "/" + postId + "?embed=1", {
        headers: { Accept: "text/html" }, redirect: "follow", signal: AbortSignal.timeout(8000)
      });
      if (response.ok) {
        const html = await response.text();
        const matchPhoto = html.match(/tgme_widget_message_photo_wrap[\s\S]{0,1800}?background-image\s*:\s*url\((?:&quot;|["']?)(https?:\/\/[^)"']+)(?:&quot;|["']?)\)/i);
        if (matchPhoto?.[1]) imageUrl = matchPhoto[1].replace(/&amp;/g, "&").replace(/\\\//g, "/");
      }
    } catch { /* mensagem indisponível ou removida */ }
  }
  if (!imageUrl) return "";
  return uploadTelegramImage(imageUrl, "restauradas/" + String(row.id) + ".img", auth);
}
export async function onRequestPost(context){
 const budget={count:0,max:MAX_SUBREQUESTS,fetch(input,init){if(this.count>=this.max){const e=new Error("Limite seguro de sub-requisições atingido.");e.code="SUBREQUEST_BUDGET";throw e;}this.count++;return fetch(input,init);}};
 try{
  const auth=await authorizeRequest(context.request,context.env||{}),body=await context.request.json().catch(()=>({}));
  const offset=Math.max(0,Number.parseInt(body.offset,10)||0),limit=Math.min(MAX_BATCH,Math.max(1,Number.parseInt(body.limit,10)||MAX_BATCH)),skip=new Set(Array.isArray(body.skip)?body.skip.map(String):[]);
  const [q,offers,networks,advertiserDomains]=await Promise.all([
   getRows(auth,"ofertas_fila","id,rede,anunciante,titulo,descricao,marca,categoria,imagem_url,imagem_origem,url_original,url_afiliado,status,origem_chave,texto_bruto",{status:"eq.pendente",order:"id.asc"},1000,budget),
   getRows(auth,"ofertas","id,rede,anunciante,titulo,marca,imagem_url,imagem_origem,link_afiliado,origem_chave,ativo",{ativo:"eq.true",rede:"not.eq.magalu",order:"id.asc"},1000,budget),
   getRows(auth,"config_redes","rede,logo_url,nome_exibicao",{ativo:"eq.true"},100,budget),
   loadAdvertiserDomains(auth,budget)
  ]);
  const logos=new Set(networks.map(x=>String(x.logo_url||"")).filter(Boolean));
  const candidates=[...q.filter(x=>!skip.has(String(x.id))&&(isFallbackImage(x.imagem_url)||logos.has(String(x.imagem_url||"")))).map(x=>({...x,_table:"ofertas_fila"})),...offers.filter(x=>!skip.has(String(x.id))&&(isFallbackImage(x.imagem_url)||logos.has(String(x.imagem_url||"")))).map(x=>({...x,_table:"ofertas"}))];
  const batch=candidates.slice(offset,offset+limit),updatedItems=[],failedItems=[];let processed=0;
  const imageEnv={...(context.env||{}),__FETCH_BUDGET:budget,__IMAGE_CACHE:new Map()};
  for(const row of batch){
   if(budget.count>=MAX_SUBREQUESTS-5)break;
   try{
    const advertiserKey=normalize(row.anunciante);
    const rowWithDomain={...row,dominio:advertiserDomains.get(advertiserKey)||""};
    const result=await resolvePendingOfferImage({row:rowWithDomain,networks,env:imageEnv,targetUrl:row.url_original||row.url_afiliado||row.link_afiliado||""}),url=result?.url||"",origin=result?.origem||"";
    if(!url||!isValidStoredImage(url))throw new Error("Não foi possível obter imagem ou logo válido.");
    const table=row._table,endpoint=new URL(auth.baseUrl+"/rest/v1/"+table);endpoint.searchParams.set("id","eq."+row.id);endpoint.searchParams.set("imagem_url",row.imagem_url?"eq."+row.imagem_url:"is.null");
    const response=await budget.fetch(endpoint,{method:"PATCH",headers:restHeaders(auth,"afiliados",{Prefer:"return=minimal"}),body:JSON.stringify({imagem_url:url,imagem_origem:origin,...((!String(row.anunciante||"").trim()||/^(?:loja parceira|parceiro|anunciante lomadee|lomadee|awin|deab|rede afiliada)$/i.test(String(row.anunciante||"").trim()))&&result?.anunciante?{anunciante:result.anunciante}:{})}),signal:AbortSignal.timeout(2500)});
    if(!response.ok)throw new Error("Falha ao atualizar "+table+" "+row.id+" (HTTP "+response.status+").");
    updatedItems.push({id:row.id,titulo:row.titulo,anunciante:result?.anunciante||row.anunciante,imagem_url:url,imagem_origem:origin,tabela:table});processed++;
   }catch(e){if(e?.code==="SUBREQUEST_BUDGET")break;failedItems.push({id:row.id,titulo:row.titulo,error:e?.message||"Falha ao restaurar imagem."});processed++;}
  }
  const nextOffset=offset+processed,remaining=Math.max(0,candidates.length-nextOffset);
  return json({ok:true,processed,updated:updatedItems.length,remaining,nextOffset,updatedItems,failedItems});
 }catch(e){const message=e?.message||"Falha ao restaurar imagens pendentes.";return json({ok:false,error:message},/autentica|sessão|acesso restrito/i.test(message)?401:500);}
}
