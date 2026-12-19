#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { inferirMarca } from "../shared/brand-utils.mjs";
import { classificarProduto } from "../shared/product-taxonomy.mjs";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { normalizarMarcaProduto } = require("../shared/catalog-utils.js");
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const CONFIG=path.join(ROOT,"config","anunciantes-awin.json"),OUTPUT=path.join(ROOT,"data","awin-ofertas.json");
const LOGO="https://ofertasincriveis.deab.com.br/logo.png",cache=new Map();
const txt=v=>String(v??"").trim(),norm=v=>txt(v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const http=v=>{try{const u=new URL(txt(v));return ["http:","https:"].includes(u.protocol)?u:null;}catch{return null;}};
export function parseCsv(s){
 s=String(s??"").replace(/^\uFEFF/,"");const rows=[];let row=[],field="",quoted=false;
 for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(c==='"'&&s[i+1]==='"'){field+='"';i++;}else if(c==='"')quoted=false;else field+=c;}else if(c==='"'&&!field)quoted=true;else if(c===","){row.push(field);field="";}else if(c==="\n"){row.push(field.replace(/\r$/,""));if(row.some(x=>x.trim()))rows.push(row);row=[];field="";}else field+=c;}
 row.push(field.replace(/\r$/,""));if(row.some(x=>x.trim()))rows.push(row);return rows;
}
export function mapearCsv(rows){
 if(!rows.length)return [];
 const names={setor:["setor","categoria"],anunciante:["anunciante","loja","merchant"],descricao:["descricao","description","promocao"],marca:["marca","brand"],de:["validade de","start date"],ate:["validade ate","validade","end date"],valor_de:["valor de","preco original","original price"],valor_para:["valor para","preco atual","sale price"],link:["link","url","landing page"]};
 const h=rows[0].map(norm),has=h.some(x=>["importar","anunciante","descricao","link","validade ate"].includes(x)),data=has?rows.slice(1):rows,idx={};
 if(has){for(const [k,v] of Object.entries(names))idx[k]=h.findIndex(x=>v.includes(x));}
 else{
  const temImportarLegado=rows[0].length>=9;
  const campos=["setor","anunciante","descricao","de","ate","valor_de","valor_para","link"];
  campos.forEach((k,i)=>idx[k]=i+(temImportarLegado?1:0));
 }
 return data.map(cols=>Object.fromEntries(Object.entries(idx).map(([k,i])=>[k,i>=0?txt(cols[i]):""])));
}

const ENTIDADES_HTML = {
  amp: '&', apos: "'", quot: '"', nbsp: ' ', lt: '<', gt: '>',
  copy: '©', reg: '®', trade: '™', euro: '€', pound: '£', cent: '¢',
  ndash: '–', mdash: '—', hellip: '…', bull: '•',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å',
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å',
  egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë',
  igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï', Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï',
  ograve: 'ò', oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', Ograve: 'Ò', Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö',
  ugrave: 'ù', uacute: 'ú', ucirc: 'û', uuml: 'ü', Ugrave: 'Ù', Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü',
  ccedil: 'ç', Ccedil: 'Ç', ntilde: 'ñ', Ntilde: 'Ñ', szlig: 'ß', yacute: 'ý', yuml: 'ÿ', Yacute: 'Ý',
  ordm: 'º', ordf: 'ª', deg: '°', micro: 'µ', times: '×', divide: '÷'
};

function decodeHtmlEntities(str) {
  return String(str ?? '').replace(/&(#(?:x[0-9a-f]+|[0-9]+)|[a-z][a-z0-9]+);/gi, (entity, code) => {
    if (code[0] === '#') {
      const hexadecimal = /^#x/i.test(code);
      const number = Number.parseInt(code.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10);
      if (!Number.isFinite(number) || number <= 0 || number > 0x10ffff || (number >= 0xd800 && number <= 0xdfff)) return entity;
      try { return String.fromCodePoint(number); } catch { return entity; }
    }
    return Object.prototype.hasOwnProperty.call(ENTIDADES_HTML, code) ? ENTIDADES_HTML[code] : entity;
  });
}

function limparTexto(valor) {
  let texto = decodeHtmlEntities(String(valor ?? ""));
  if (/Ã[\u0080-\u00bf]|Â[\u0080-\u00bf]/.test(texto)) {
    try {
      texto = texto.replace(/[\u0000-\u00ff]+/g, (trecho) => {
        const corrigido = Buffer.from(trecho, "latin1").toString("utf8");
        return corrigido.includes("\uFFFD") ? trecho : corrigido;
      });
    } catch {}
  }
  return texto.replace(/\s+/g, " ").trim();
}

function extrairPrecoDescricao(descricao) {
  const texto = limparTexto(descricao);
  const padroes = [
    /(?:\bpor\b\s*)?R\$\s*(\d{1,3}(?:\.\d{3})*(?:,\d{2})?|\d+(?:,\d{2})?)/gi,
    /\bs[oó]\s*(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/gi
  ];
  for (const padrao of padroes) {
    let match;
    while ((match = padrao.exec(texto))) {
      const prefixo = texto.slice(Math.max(0, match.index - 45), match.index + (match[0].match(/R\$/i)?.index || 0)).trim();
      if (/(?:compras\s+)?acima\s+de\s*$/i.test(prefixo)) continue;
      const valor = num(match[1]);
      if (valor > 0) return valor;
    }
  }
  return 0;
}

function isoDate(v){const s=txt(v);let m=s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);if(m)return m[3]+"-"+m[2]+"-"+m[1];m=s.match(/^(\d{4})-(\d{2})-(\d{2})/);return m?m[1]+"-"+m[2]+"-"+m[3]:"";}
function today(d){const p=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d),g=k=>p.find(x=>x.type===k)?.value||"";return g("year")+"-"+g("month")+"-"+g("day");}
function num(v){let s=txt(v);if(!s||s==="-")return null;s=s.replace(/[^\d,.-]/g,"");if(!/\d/.test(s))return null;if(s.includes(",")&&s.includes("."))s=s.lastIndexOf(",")>s.lastIndexOf(".")?s.replace(/\./g,"").replace(",","."):s.replace(/,/g,"");else if(s.includes(","))s=s.replace(/\./g,"").replace(",",".");const n=Number(s);return Number.isFinite(n)&&n>=0?n:null;}
function domain(p){let s=txt(p.displayUrl||p.url||p.website);if(!s.includes("://"))s="https://"+s;return http(s)?.hostname.replace(/^www\./i,"").toLowerCase()||"";}
function clean(c={}){return {publisher_id:"750521",modo:c.modo==="somente_lista"?"somente_lista":"todos_aprovados",bloquear_ids:Array.isArray(c.bloquear_ids)?c.bloquear_ids.map(String):[],bloquear_nomes:Array.isArray(c.bloquear_nomes)?c.bloquear_nomes.map(norm):[],anunciantes:Array.isArray(c.anunciantes)?c.anunciantes:[]};}
function parceiro(r,programs,cfg){
 const id=txt(r.merchant_id||r.merchantId||r.awinmid),name=norm(r.anunciante),host=http(r.link)?.hostname.replace(/^www\./i,"").toLowerCase()||"";
 const p=(id&&programs.find(x=>String(x.id)===id))||programs.find(x=>{const c=cfg.anunciantes.find(a=>String(a.merchant_id)===String(x.id));return [x.name,c?.nome,...(c?.aliases||[])].some(v=>v&&norm(v)===name);})||programs.find(x=>{const c=cfg.anunciantes.find(a=>String(a.merchant_id)===String(x.id)),d=domain(x)||txt(c?.dominio).replace(/^www\./i,"").toLowerCase();return d&&(host===d||host.endsWith("."+d));});
 if(!p)return null;const mid=String(p.id),c=cfg.anunciantes.find(x=>String(x.merchant_id)===mid),n=txt(p.name||c?.nome||r.anunciante);
 if(cfg.bloquear_ids.includes(mid)||cfg.bloquear_nomes.includes(norm(n))||cfg.bloquear_nomes.includes(name)||c?.ativo===false)return null;
 if(cfg.modo==="somente_lista"&&(!c||c.ativo!==true))return null;return {id:mid,nome:n,logoUrl:http(p.logoUrl||p.logo_url||c?.logo_url)?.toString()||""};
}
function imagemUtil(url){
 const u=http(url);if(!u)return false;
 const path=u.pathname.toLowerCase();
 if(/(?:pixel|spacer|blank|transparent|placeholder|default|no-image|noimage|logo[-_]?generic|favicon|sprite|icon(?:-|_|\.)|1x1)/i.test(path))return false;
 if(/\.(?:svg)(?:$)/i.test(path))return false;
 if(/(?:^|[?&])(?:width|w|height|h)=(?:1|16|32)(?:&|$)/i.test(u.search)||/(?:^|[?&])(?:width|w)=(?:1)(?:&|$)/i.test(u.search)&&/(?:^|[?&])(?:height|h)=(?:1)(?:&|$)/i.test(u.search))return false;
 return true;
}
async function imagem(url){
 if(cache.has(url))return cache.get(url);
 const task=(async()=>{
  const candidatos=[];
  try{
   const r=await fetch(url,{
    redirect:"follow",signal:AbortSignal.timeout(5000),
    headers:{
     "User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
     "Accept":"text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
     "Accept-Language":"pt-BR,pt;q=0.9"
    }
   });
   if(!r.ok)return "";
   const html=await r.text(),base=r.url||url;
   const tags=html.match(/<meta\b[^>]*>/gi)||[];
   const attr=(tag,name)=>{
    const quoted=tag.match(new RegExp("\\b"+name+"\\s*=\\s*\"([^\"]*)\"","i"))
      ||tag.match(new RegExp("\\b"+name+"\\s*=\\s*'([^']*)'","i"));
    return quoted?.[1]||"";
   };
   for(const tag of tags){
    const key=(attr(tag,"property")||attr(tag,"name")).toLowerCase();
    if(key==="og:image"||key==="twitter:image"){
     const candidate=attr(tag,"content");if(candidate)candidatos.push(candidate);
    }
   }
   for(const tag of html.match(/<link\b[^>]*>/gi)||[]){
    if(/\brel\s*=\s*["']image_src["']/i.test(tag)){const candidate=attr(tag,"href");if(candidate)candidatos.push(candidate);}
   }
   for(const script of html.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi)||[]){
    const raw=script.replace(/^<script\b[^>]*>/i,"").replace(/<\/script>$/i,"");
    try{
     const parsed=JSON.parse(raw),pending=[parsed];
     while(pending.length){
      const item=pending.pop();if(!item||typeof item!=="object")continue;
      if(Array.isArray(item)){pending.push(...item);continue;}
      const value=item.image,entries=Array.isArray(value)?value:[value];
      for(const entry of entries){const candidate=typeof entry==="string"?entry:entry?.url||entry?.contentUrl;if(candidate)candidatos.push(candidate);}
      pending.push(...Object.values(item));
     }
    }catch{}
   }
   for(const candidate of candidatos){
    try{const imageUrl=new URL(decodeHtmlEntities(candidate),base).toString();if(imagemUtil(imageUrl))return imageUrl;}catch{}
   }
  }catch{}
  return "";
 })();
 cache.set(url,task);return task;
}
function cleanDestination(value){
 const u=http(value);if(!u)return "";
 u.hash="";
 for(const key of [...u.searchParams.keys()])if(/^(utm_.+|awc|clickref|gclid|fbclid|msclkid|_ga)$/i.test(key))u.searchParams.delete(key);
 return u.toString();
}
function affiliate(url,mid){const u=http(url);if(!u)return "";if(u.hostname.endsWith("awin1.com"))return u.toString();return "https://www.awin1.com/cread.php?awinmid="+mid+"&awinaffid=750521&clickref=site_ofertas&ued="+encodeURIComponent(u.toString());}
export function makeId(mid,url,desc){return "oferta-"+crypto.createHash("sha256").update(mid+"|"+url+"|"+desc).digest("hex").slice(0,10);}

function marcaConfiavel(valor, anunciante) {
 const marca=txt(valor);
 if(!marca||/^(?:marca|generica|genérica|generico|genérico|diversos|sortidos|sem marca|outros|unknown|n\/?a|nao informado|não informado|null|undefined|[-–—]+|placeholder)$/i.test(marca))return false;
 return !anunciante||norm(marca)!==norm(anunciante);
}

export function normalizarMarcaOferta({marca="",anunciante="",titulo="",descricao=""}={}) {
 const normalizada=normalizarMarcaProduto({marca,anunciante,titulo,descricao});
 if(marcaConfiavel(normalizada,anunciante))return txt(normalizada);
 const inferida=inferirMarca(titulo,descricao);
 return marcaConfiavel(inferida,anunciante)?txt(inferida):"";
}
export function badgePromocional(url){
 try{
  const destino=http(url);if(!destino)return "";
  if(/\/produto\//i.test(destino.pathname))return "";
  return /\/(?:ofertas?|promoc(?:ao|oes)|cupons?)(?:\/|$)/i.test(destino.pathname)?"Vitrine promocional":"";
 }catch{return "";}
}
function precosDescricao(descricao){
 const texto=limparTexto(descricao);
 const m=texto.match(/de\s*R\$\s*([\d.]+,\d{2})\s*(?:por|para)\s*R\$\s*([\d.]+,\d{2})/i);
 return m?{original:num(m[1])||0,atual:num(m[2])||0}:null;
}
export async function validarOfertas(rows,programs,rawConfig,opts={}){
 const cfg=clean(rawConfig),now=opts.now||new Date(),day=today(now),getImage=opts.buscarImagem||imagem;
 const stats={lidos:rows.length,ignorados:0,expirados:0,naoParceiros:0,invalidos:0,aprovados:0,porLoja:{}},ofertas=[];
 for(const r of rows){
  const advertiser=limparTexto(r.anunciante),desc=limparTexto(r.descricao),dest=http(r.link);
  if(!advertiser||!desc||!dest){stats.invalidos++;continue;}
  const validityStart=isoDate(r.de),expiry=isoDate(r.ate);
  if(expiry&&expiry<day){stats.expirados++;continue;}
  const registro={...r,anunciante:advertiser,descricao:desc,link:dest.toString()};
  const p=parceiro(registro,programs,cfg);if(!p){stats.naoParceiros++;continue;}
  const destinoLimpo=cleanDestination(dest.toString());
  let original=num(r.valor_de)??0,current=num(r.valor_para)??0;
  if(original<=0||current<=0){
   const pair=precosDescricao(desc);
   if(pair){if(original<=0)original=pair.original;if(current<=0)current=pair.atual;}
  }
  if(current<=0)current=extrairPrecoDescricao(desc);
  const discount=original>current&&current>0?Math.round((1-current/original)*100):0;
  const setor=limparTexto(r.setor),marca=normalizarMarcaOferta({marca:r.marca||"",anunciante:limparTexto(p.nome),titulo:desc,descricao:desc});
  const taxonomia=classificarProduto({titulo:desc,descricao:desc,categoriaBruta:setor,marca,loja:limparTexto(p.nome)});
  const imagemPromocao=await getImage(destinoLimpo);
  const imagemAnunciante=p.logoUrl||"";
  ofertas.push({
   id:makeId(p.id,destinoLimpo,desc),rede:"awin",anunciante:limparTexto(p.nome),
   titulo:desc.slice(0,180),marca,descricao:desc,categoria:taxonomia.categoria,grupo:taxonomia.grupo,tags:taxonomia.tags,
   imagem_url:imagemPromocao||imagemAnunciante||LOGO,logo_anunciante_url:imagemAnunciante,
   validade_de:validityStart,validade_ate:expiry,preco_original:original,preco_atual:current,
   desconto_percentual:discount,comissao_estimada:"",link_afiliado:affiliate(destinoLimpo,p.id),
   sub_id:"site_ofertas",atualizado_em:now.toISOString(),badge:badgePromocional(destinoLimpo)||null
  });
  stats.aprovados++;stats.porLoja[p.nome]=(stats.porLoja[p.nome]||0)+1;
 }
 return {ofertas,stats};
}
async function apiJson(url,token){const r=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("Awin HTTP "+r.status);return r.json();}
async function atualizarConfig(programs){
 let c;try{c=clean(JSON.parse(await fs.readFile(CONFIG,"utf8")));}catch(e){if(e.code!=="ENOENT")throw e;c=clean();}
 for(const p of programs){const id=String(p.id),old=c.anunciantes.find(x=>String(x.merchant_id)===id),d=domain(p);if(old){if(!old.nome)old.nome=txt(p.name);if(!old.dominio&&d)old.dominio=d;if(http(p.logoUrl||p.logo_url))old.logo_url=http(p.logoUrl||p.logo_url).toString();if(!Array.isArray(old.aliases))old.aliases=[];if(typeof old.ativo!=="boolean")old.ativo=true;}else c.anunciantes.push({merchant_id:id,nome:txt(p.name),ativo:true,aliases:[],dominio:d,logo_url:http(p.logoUrl||p.logo_url)?.toString()||""});}
 await fs.mkdir(path.dirname(CONFIG),{recursive:true});await fs.writeFile(CONFIG,JSON.stringify(c,null,2)+"\n");return c;
}
async function main(){
 const token=txt(process.env.AWIN_TOKEN);if(!token){console.warn("AWIN_TOKEN ausente; ofertas existentes preservadas.");return;}
 let programs;try{const p=await apiJson("https://api.awin.com/publishers/750521/programmes?relationship=joined",token);programs=Array.isArray(p)?p:(p.programmes||p.data||[]);}catch(e){console.warn("API joined indisponível; ofertas anteriores preservadas:",e.message);return;}
 const cfg=await atualizarConfig(programs);let rows=[];const csv=txt(process.env.FEED_AWIN_OFERTAS_CSV_URL);
 if(csv){if(!http(csv))throw Error("URL CSV inválida.");const r=await fetch(csv,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("CSV Awin HTTP "+r.status);rows=mapearCsv(parseCsv(await r.text()));}
 else{try{const p=await apiJson("https://api.awin.com/publishers/750521/promotions",token),list=Array.isArray(p)?p:(p.promotions||p.data||[]);rows=list.map(x=>({setor:x.category||x.type||"Ofertas e Promoções",anunciante:x.advertiserName||x.merchantName||x.advertiser?.name||"",descricao:x.description||x.title||"",de:x.startDate||x.start_date||"",ate:x.endDate||x.expiryDate||"",valor_de:"-",valor_para:"-",link:x.url||x.landingPageUrl||x.clickThroughUrl||"",merchant_id:x.advertiserId||x.merchantId||x.advertiser?.id||""}));}catch(e){console.warn("API promotions indisponível; ofertas anteriores preservadas:",e.message);return;}}
 const out=await validarOfertas(rows,programs,cfg);await fs.mkdir(path.dirname(OUTPUT),{recursive:true});await fs.writeFile(OUTPUT,JSON.stringify(out.ofertas,null,2)+"\n");
 console.log("FeedAwin_Ofertas: lidos="+out.stats.lidos+"; expirados="+out.stats.expirados+"; não parceiros/bloqueados="+out.stats.naoParceiros+"; inválidos="+out.stats.invalidos+"; aprovados="+out.stats.aprovados+".");
 for(const [loja,n] of Object.entries(out.stats.porLoja))console.log("Ofertas aprovadas — "+loja+": "+n+".");
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error("Falha no coletor Awin:",e.message);process.exitCode=1;});
