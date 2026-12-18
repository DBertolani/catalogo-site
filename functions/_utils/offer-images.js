import { storeLogoUrl } from "../../shared/store-logos.mjs";
const FALLBACK="https://ofertasincriveis.deab.com.br/logo.png";
const norm=v=>String(v||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const BRANDS=[
 ["shopinfo","shopinfo.com.br"],["xiaomi|mi brasil|redmi|poco|robot vacuum|dl comercio","mi.com"],["malwee","malwee.com.br"],["gazin","gazin.com.br"],
 ["camisaria colombo","camisariacolombo.com.br"],["lojas colombo|colombo","colombo.com.br"],["kappesberg","kappesberg.com"],["mobly","mobly.com.br"],["madeiramadeira|madeira madeira","madeiramadeira.com.br"],
 ["britania","britania.com.br"],["brastemp","brastemp.com.br"],["motorola","motorola.com.br"],["lg","lg.com"],["leroy merlin","leroymerlin.com.br"],
 ["dafiti","dafiti.com.br"],["fast shop|fastshop","fastshop.com.br"],["casas bahia","casasbahia.com.br"],["ponto","ponto.com.br"],
 ["extra","extra.com.br"],["riachuelo","riachuelo.com.br"],["renner","lojasrenner.com.br"],["centauro","centauro.com.br"],["netshoes","netshoes.com.br"],
 ["nike","nike.com.br"],["adidas","adidas.com.br"],["puma","br.puma.com"],["samsung","samsung.com"],["apple","apple.com"],["sony","sony.com.br"],
 ["dell","dell.com"],["lenovo","lenovo.com"],["asus","asus.com"],["acer","acer.com"],["hp","hp.com"],["jbl","jbl.com.br"],["stanley","stanley1913.com.br"],
 ["electrolux","electrolux.com.br"],["consul","consul.com.br"],["philips","philips.com.br"],["philco","philco.com.br"],["mondial","mondial.com.br"],
 ["arno","arno.com.br"],["oster","oster.com.br"],["tramontina","tramontina.com.br"],["nespresso","nespresso.com"],["dolce gusto","dolce-gusto.com.br"],
 ["beleza na web|belezanaweb","belezanaweb.com.br"],["epoca cosmeticos","epocacosmeticos.com.br"],["sephora","sephora.com.br"],["boticario","boticario.com.br"],
 ["natura","natura.com.br"],["petz","petz.com.br"],["cobasi","cobasi.com.br"],["kabum","kabum.com.br"],["pichau","pichau.com.br"],
 ["terabyte","terabyteshop.com.br"],["carrefour","carrefour.com.br"],["magalu|magazine luiza","magazineluiza.com.br"],["amazon","amazon.com.br"],
 ["mercado livre|mercadolivre","mercadolivre.com.br"],["shopee","shopee.com.br"]
];
const DISPLAY={"madeiramadeira.com.br":"MadeiraMadeira","magazineluiza.com.br":"Magazine Luiza","mi.com":"Xiaomi","malwee.com.br":"Malwee","gazin.com.br":"Gazin","camisariacolombo.com.br":"Camisaria Colombo","colombo.com.br":"Lojas Colombo","britania.com.br":"Britânia","brastemp.com.br":"Brastemp","motorola.com.br":"Motorola","kappesberg.com":"Kappesberg","mobly.com.br":"Mobly"};
const DIRECT_LOGOS={
 "kappesberg.com":"https://kappesberg.vtexassets.com/assets/vtex.file-manager-graphql/images/fd7a12cf-2a46-4690-9ed3-c9a2eb8d1ba3___6e6ebdc7efc1144ec128539950638d20.png",
 "mobly.com.br":"https://logodownload.org/wp-content/uploads/2020/02/mobly-logo.png",
 "gazin.com.br":"https://www.lomadee.com.br/_next/image?q=75&url=https%3A%2F%2Fcdn.lomadee.com.br%2Flogos%2Fbb109aaa-cf69-45ba-8d0f-c3feb6fe8997%2Flogo&w=512",
 "britania.com.br":"https://logodownload.org/wp-content/uploads/2017/04/britania-logo.png",
 "mi.com":"https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Xiaomi_logo_%282021-%29.svg/512px-Xiaomi_logo_%282021-%29.svg.png"
};
function safe(v){try{const u=new URL(String(v||""));const h=u.hostname.toLowerCase();if(u.protocol!=="https:"||u.username||u.password||!h||h==="localhost"||h.endsWith(".local")||/^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h)||h==="::1"||h.startsWith("fc")||h.startsWith("fd")||/\.svg(?:$|[?#])/i.test(u.href))return null;return u;}catch{return null;}}
function generic(v){const s=String(v||"");return /t3\.gstatic\.com\/faviconV2|ofertasincriveis\.deab\.com\.br\/logo\.png|logo[-_]?deab|placeholder|no[-_]?image|image[-_]?not[-_]?available|brandmark|clearbit|\.ico(?:$|[?#])/i.test(s)||(/favicon/i.test(s)&&!/faviconV2/i.test(s));}
function fetchExternal(env,input,init){return env?.__FETCH_BUDGET?.fetch?env.__FETCH_BUDGET.fetch(input,init):fetch(input,init);}
async function raster(v,env={}){const u=safe(v);if(!u||generic(u.href))return "";if(env.__NO_EXTERNAL_IMAGE_FETCH)return u.href;const cache=env.__IMAGE_CACHE||(env.__IMAGE_CACHE=new Map()),key="raster:"+u.href;if(cache.has(key))return cache.get(key);const task=(async()=>{try{const r=await fetchExternal(env,u,{headers:{Accept:"image/png,image/jpeg,image/webp",Range:"bytes=0-0"},redirect:"follow",signal:AbortSignal.timeout(2500)});const t=String(r.headers.get("content-type")||"").split(";")[0].trim().toLowerCase(),final=safe(r.url||u.href),ok=r.ok&&final&&["image/png","image/jpeg","image/webp"].includes(t);try{await r.body?.cancel();}catch{}return ok?final.href:"";}catch{return "";}})();cache.set(key,task);return task;}
function domainFor(name){const n=norm(name);return BRANDS.find(([aliases])=>aliases.split("|").some(alias=>n===norm(alias)))?.[1]||"";}
function cleanProductTitle(value,brand=""){
 let s=String(value||"").replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim();
 for(let i=0;i<4;i++)s=s.replace(/^\s*(?:(?:lan[cç]amento|promo[cç][aã]o|oferta|cupom)\s*:\s*|outlet\b\s*[:\-]?\s*|chegou\b\s*[:\-]?\s*|at[eé]\s*\d{1,3}\s*%\s*off\b\s*[:\-]?\s*|\d{1,3}\s*%\s*off\b\s*[:\-]?\s*)/i,"");
 s=s.replace(/\b\d{1,3}\s+por\s+R\$\s*[\d.,]+\s+e\s+\d+\s+por\s+R\$\s*[\d.,]+/ig," ");
 s=s.replace(/\s+(?:por|a partir de)\s+R\$\s*[\d.,]+(?:\s*(?:e|\/)\s*\d+\s*por\s*R\$\s*[\d.,]+)?/ig,"");
 s=s.replace(/à\s*vista|a\s*vista|sem\s+juros/ig," ");
 s=s.replace(/\b20\d{2}[./-]\d{1,2}(?:[./-]\d{1,2})?\b/g," ");
 s=s.replace(/\s*[-|–—]\s*(?:lan[cç]amento|promo[cç][aã]o|oferta|cupom|outlet)\b.*$/i,"");
 s=s.replace(/\s{2,}/g," ").replace(/^[\s:|,-]+|[\s:|,-]+$/g,"").trim();
 const brandText=String(brand||"").trim(),b=norm(brandText);
 if(brandText){
  const model=s.match(/\b[A-Z0-9]{5,}(?:-[A-Z0-9]+)?\b/);
  if(model&&/britania|brastemp|motorola|malwee|gazin|colombo/.test(b))s=model[0]+" "+(DISPLAY[domainFor(brandText)]||brandText);
  if(/xiaomi|mi brasil/.test(b)&&/^(?:robot vacuum|vacuum|smart band|poco)\b/i.test(s))s="Xiaomi "+s;
 }
 return s.replace(/\s+/g," ").trim();
}
function detectAdvertiser({loja="",anunciante="",nome="",dominio="",domain="",targetUrl="",titulo="",title="",promotionTitle="",productTitle=""}={}){
 const merchantText=norm([loja,anunciante,nome].join(" "));

 let host="";
 for(const candidate of [dominio,domain]){
  try{const u=new URL(/^https?:\/\//i.test(String(candidate||""))?candidate:"https://"+candidate);if(u.hostname)host=u.hostname.toLowerCase().replace(/^www\./,"");}catch{}
  if(host&&!/(?:lomadee|redir\.lomadee|awin1?\.com|bit\.ly|oi\.deab\.com\.br)/i.test(host))break;
 }
 const entry=BRANDS.find(([aliases])=>aliases.split("|").some(alias=>merchantText===norm(alias)));
 let resolvedDomain=entry?.[1]||"";
 if(!resolvedDomain&&host&&!/(?:lomadee|redir\.lomadee|awin1?\.com|bit\.ly|oi\.deab\.com\.br)/i.test(host))resolvedDomain=host;
 const display=resolvedDomain?(DISPLAY[resolvedDomain]||BRANDS.find(x=>x[1]===resolvedDomain)?.[0].split("|")[0].replace(/\b\w/g,c=>c.toUpperCase())||resolvedDomain):String(anunciante||loja||nome||"").trim();
 const cleanDisplay=/^(?:loja parceira|parceiro|anunciante lomadee|lomadee|awin|deab|rede afiliada)$/i.test(display)?"":display;
 return {name:cleanDisplay||resolvedDomain||"",domain:resolvedDomain};
}
function candidates(c){return [c?.bannerUrl,c?.banner_url,c?.promotion?.image,c?.coupon?.banner,c?.creative?.image,c?.creative?.imageUrl,c?.imageUrl,c?.image_url,c?.image,c?.thumbnail,c?.thumbnailUrl,c?.thumbnail_url].map(v=>typeof v==="string"?v:v?.url||v?.src||"").filter(Boolean);}
function productImage(p){return String(p?.imagem_url||p?.imagem||p?.image_url||p?.image||"").trim();}
function matchProduct(p,title,advertiser){const words=norm(title).split(" ").filter(w=>w.length>2).slice(0,7);const text=norm([p?.titulo,p?.anunciante,p?.marca].join(" "));return words.length&&words.filter(w=>text.includes(w)).length>=Math.min(2,words.length)&&(!advertiser||!p?.anunciante||text.includes(norm(advertiser))||norm(advertiser).includes(norm(p.anunciante)));}
async function catalogImage(env,title,advertiser){
 if(env.__NO_EXTERNAL_IMAGE_FETCH)return "";
 const cache=env.__IMAGE_CACHE||(env.__IMAGE_CACHE=new Map()),key="catalog:"+norm(title)+"|"+norm(advertiser);
 if(cache.has(key))return cache.get(key);
 const task=(async()=>{
  try{if(env?.ASSETS?.fetch){const r=await env.ASSETS.fetch(new Request("https://assets.local/data/destaques.json"));if(r.ok){const rows=await r.json(),p=(Array.isArray(rows)?rows:[]).find(x=>matchProduct(x,title,advertiser)),im=await raster(productImage(p),env);if(im)return im;}}}catch{}
  try{if(env?.ASSETS?.fetch){const r=await env.ASSETS.fetch(new Request("https://assets.local/data/indice-busca.json"));if(r.ok){const d=await r.json(),f=Array.isArray(d.campos)?d.campos:[],ix=Object.fromEntries(f.map((v,i)=>[v,i])),dict=d.dicionarios||{},rows=(d.itens||[]).map(row=>Array.isArray(row)?({id:row[ix.id],titulo:row[ix.titulo],anunciante:dict.anunciantes?.[row[ix.anunciante]],marca:dict.marcas?.[row[ix.marca]],bloco:dict.blocos?.[row[ix.bloco]]}):row),p=rows.find(x=>matchProduct(x,title,advertiser));if(p?.bloco&&p.id){const b=await env.ASSETS.fetch(new Request("https://assets.local/data/blocos/"+p.bloco));if(b.ok){const products=await b.json(),full=products.find(x=>String(x.id)===String(p.id)),im=await raster(productImage(full),env);if(im)return im;}}}}}catch{}
  try{const base=String(env?.SUPABASE_URL||"").replace(/\/+$/,""),apiKey=String(env?.SUPABASE_SERVICE_ROLE_KEY||env?.SUPABASE_ANON_KEY||"");if(base&&apiKey){const u=new URL(base+"/rest/v1/ofertas");u.searchParams.set("select","titulo,anunciante,marca,imagem_url");u.searchParams.set("ativo","eq.true");u.searchParams.set("titulo","ilike.*"+String(title||"").split(/\s+/).filter(x=>x.length>2).slice(0,4).join("*")+"*");u.searchParams.set("limit","30");const r=await fetchExternal(env,u,{headers:{apikey:apiKey,Authorization:"Bearer "+apiKey,Accept:"application/json","Accept-Profile":"afiliados"},signal:AbortSignal.timeout(2500)});if(r.ok){const rows=await r.json(),p=rows.find(x=>matchProduct(x,title,advertiser)),im=await raster(productImage(p),env);if(im)return im;}}}catch{}
  return "";
 })();cache.set(key,task);return task;
}
function metaImages(html,page){const decode=v=>String(v||"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'");const found=[];for(const tag of String(html).match(/<meta\b[^>]*>/gi)||[]){const prop=(tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)||[])[1]||"";if(!/^(og:image(?::secure_url)?|twitter:image)$/i.test(prop))continue;const val=(tag.match(/\bcontent\s*=\s*["']([^"']+)["']/i)||[])[1];try{const u=new URL(decode(val),page);if(safe(u.href))found.push(u.href);}catch{}}for(const m of String(html).matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){try{const d=JSON.parse(m[1]),q=Array.isArray(d)?[...d]:[d];while(q.length){const x=q.shift();if(!x||typeof x!=="object")continue;if(Array.isArray(x)){q.push(...x);continue;}if(x["@graph"])q.push(...x["@graph"]);if(/Product/i.test(String(x["@type"]||""))){const im=Array.isArray(x.image)?x.image:typeof x.image==="object"?[x.image.url]:[x.image];for(const value of im){if(!value)continue;const u=new URL(value,page);if(safe(u.href))found.push(u.href);}}}}catch{}}return [...new Set(found)];}
async function pageImage(value,env={}){if(env.__NO_EXTERNAL_IMAGE_FETCH)return "";const u=safe(value);if(!u)return "";try{const r=await fetchExternal(env,u,{headers:{Accept:"text/html,application/xhtml+xml"},redirect:"follow",signal:AbortSignal.timeout(2500)});if(!r.ok||!/html/i.test(r.headers.get("content-type")||""))return "";const page=r.url||u.href;const html=(await r.text()).slice(0,1200000);for(const candidate of metaImages(html,page)){const image=await raster(candidate,env);if(image)return image;}return "";}catch{return "";}}
async function finalDestination(value,env={}){
 const u=safe(value);if(!u)return "";
 const host=u.hostname.toLowerCase().replace(/^www\./,"");
 if(/^(?:awin1?\.com)$/.test(host)){
  const tracked=u.searchParams.get("ued")||u.searchParams.get("url")||"";
  if(tracked){try{const destination=safe(decodeURIComponent(tracked));if(destination)return destination.href;}catch{}}
 }
 if(!/(?:^|\.)(?:redir\.lomadee\.com|lmdee\.link|awin1?\.com|bit\.ly|t\.co)$/.test(host))return u.href;
 try{
  const r=await fetchExternal(env,u,{headers:{Accept:"text/html,application/xhtml+xml,*/*"},redirect:"follow",signal:AbortSignal.timeout(2500)});
  const final=safe(r.url||"");try{await r.body?.cancel();}catch{}return final?.href||"";
 }catch{return "";}
}
function faviconFor(domain){const u=new URL("https://t3.gstatic.com/faviconV2");u.searchParams.set("client","SOCIAL");u.searchParams.set("type","FAVICON");u.searchParams.set("fallback_opts","TYPE,SIZE,URL");u.searchParams.set("url","https://"+(String(domain).startsWith("www.")?domain:"www."+domain));u.searchParams.set("size","256");return u.href;}
async function logoImage(advertiser,networks,detected,env={}){
 if(env.__NO_EXTERNAL_IMAGE_FETCH)return storeLogoUrl(detected.name || advertiser.nome || advertiser.name || advertiser.anunciante)|| (detected.domain?faviconFor("www."+detected.domain):FALLBACK);
 for(const v of [advertiser.logoUrl,advertiser.logo_url,advertiser.imageUrl,advertiser.image_url]){const im=await raster(v,env);if(im)return im;}
 const direct=await raster(DIRECT_LOGOS[detected.domain]||"",env);if(direct)return direct;
 const page=await brandPageLogo(detected.domain,env);if(page)return page;
 if(detected.domain){const icon=await raster(faviconFor(detected.domain),env);if(icon)return icon;}
 const local=storeLogoUrl(detected.name || advertiser.nome || advertiser.name || advertiser.anunciante);if(local)return local;
 return detected.domain?"":FALLBACK;
}
async function brandPageLogo(domain,env={}){
 if(!domain||env.__NO_EXTERNAL_IMAGE_FETCH)return "";
 const cache=env.__IMAGE_CACHE||(env.__IMAGE_CACHE=new Map()),key="brand-page-logo:"+domain;
 if(cache.has(key))return cache.get(key);
 const task=(async()=>{
  try{
   const page="https://"+domain+"/";
   const response=await fetchExternal(env,page,{headers:{Accept:"text/html,application/xhtml+xml"},redirect:"follow",signal:AbortSignal.timeout(2500)});
   if(!response.ok||!/html/i.test(response.headers.get("content-type")||""))return "";
   const html=(await response.text()).slice(0,700000),candidates=[];
   for(const tag of html.match(/<(?:img|source)\b[^>]*>/gi)||[]){
    const attrs=(tag.match(/\b(?:alt|class|id|src|data-src|srcset)\s*=\s*["'][^"']*["']/gi)||[]).join(" ");
    if(!/logo|brand|marca/i.test(attrs))continue;
    const src=(tag.match(/\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i)||[])[1];
    const set=(tag.match(/\bsrcset\s*=\s*["']([^"']+)["']/i)||[])[1];
    for(const value of [src,...String(set||"").split(",").map(x=>x.trim().split(/\s+/)[0])])if(value){try{candidates.push(new URL(value,response.url||page).href);}catch{}}
   }
   for(const candidate of [...new Set(candidates)]){const image=await raster(candidate,env);if(image)return image;}
   return "";
  }catch{return "";}
 })();
 cache.set(key,task);return task;
}
export async function resolveLomadeeImage({campaign={},advertiser={},networks=[],env={},targetUrl=""}={}){
 const promotionTitle=campaign.nome_promocao||campaign.titulo_promocao||campaign.promotion_name||campaign.campaign_name||campaign.campaignName||campaign.name||campaign.offer_title||"";
 const productTitle=campaign.titulo_produto||campaign.product_title||campaign.nome_produto||campaign.product_name||campaign.titulo||campaign.title||campaign.description||"";
 const groupTitle=campaign.grupo_produto||campaign.tipo_produto||campaign.product_type||campaign.categoria||campaign.category||"";
 const finalUrl=await finalDestination(targetUrl||campaign.url||campaign.targetUrl||campaign.destinationUrl||campaign.landingPage||"",env);
 const detected=detectAdvertiser({loja:campaign.loja||advertiser.loja,anunciante:advertiser.nome||advertiser.name||advertiser.anunciante||campaign.anunciante,nome:advertiser.nome||advertiser.name,dominio:advertiser.dominio,domain:advertiser.domain,targetUrl:finalUrl||targetUrl,promotionTitle,titulo:productTitle,productTitle});
 for(const v of candidates(campaign)){const im=await raster(v,env);if(im)return {url:im,origem:"promocao",titulo_busca:String(promotionTitle||productTitle||groupTitle)};}
 const searches=[promotionTitle,productTitle,groupTitle].filter((value,index,list)=>String(value||"").trim()&&list.findIndex(x=>norm(x)===norm(value))===index);
 let cleanTitle="";
 for(const raw of searches){
  cleanTitle=cleanProductTitle(raw,detected.name);
  if(!cleanTitle)continue;
  const product=await catalogImage(env,cleanTitle,detected.name);
  if(product)return {url:product,origem:"produto",titulo_busca:cleanTitle};
 }
 const page=await pageImage(finalUrl||targetUrl||campaign.url||campaign.targetUrl||campaign.destinationUrl||campaign.landingPage||"",env);
 if(page)return {url:page,origem:"produto",titulo_busca:cleanTitle};
 const logo=await logoImage({...advertiser,nome:detected.name||advertiser.nome,dominio:detected.domain||advertiser.dominio},networks,detected,env);
 return {url:logo,origem:logo===FALLBACK?"logo_deab":logo?"logo_anunciante":"logo_indisponivel",titulo_busca:cleanTitle||String(promotionTitle||productTitle||groupTitle),anunciante:detected.name||"",dominio:detected.domain||""};
}
export async function resolvePendingOfferImage({row,networks=[],env={},targetUrl=""}){
 const config=(networks||[]).find(item=>String(item.rede||"").toLowerCase()===String(row.rede||"").toLowerCase());
 const detected=detectAdvertiser({loja:row.loja,anunciante:row.anunciante,nome:row.nome_anunciante||row.advertiser_name||row.merchant,dominio:row.dominio,targetUrl,titulo:row.titulo});
 const current=String(row.imagem_url||"");
 const isLogo=current&&(/logo\.png(?:$|[?#])/i.test(current)||[config?.logo_url,row.logo_url].filter(Boolean).includes(current));
 const result=await resolveLomadeeImage({campaign:{nome_promocao:row.nome_promocao||row.titulo_promocao||row.promotion_name||row.campaign_name,title:row.titulo,product_title:row.titulo_produto||row.product_title||row.nome_produto,grupo_produto:row.grupo_produto||row.tipo_produto||row.categoria,description:row.descricao,loja:row.loja,imageUrl:isLogo?"":current},advertiser:{nome:detected.name||row.anunciante,dominio:detected.domain||row.dominio,logo_url:row.logo_url},networks,env,targetUrl});
 return {...result,anunciante:result?.anunciante||detected.name||"",dominio:result?.dominio||detected.domain||""};
}
export const __test={metaImages,domainFor,generic,candidates,cleanProductTitle,detectAdvertiser,matchProduct};