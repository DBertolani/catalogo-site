#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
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
 if(!rows.length)return [];const names={setor:["setor","categoria"],anunciante:["anunciante","loja","merchant"],descricao:["descricao","description","promocao"],de:["validade de","start date"],ate:["validade ate","validade","end date"],valor_de:["valor de","preco original","original price"],valor_para:["valor para","preco atual","sale price"],link:["link","url","landing page"]};
 const h=rows[0].map(norm),has=h.some(x=>["anunciante","descricao","link","validade ate"].includes(x)),data=has?rows.slice(1):rows,idx={};
 if(has){for(const [k,v] of Object.entries(names))idx[k]=h.findIndex(x=>v.includes(x));}else{const off=rows[0].length>=9?1:0;["setor","anunciante","descricao","de","ate","valor_de","valor_para","link"].forEach((k,i)=>idx[k]=i+off);}
 return data.map(cols=>Object.fromEntries(Object.entries(idx).map(([k,i])=>[k,i>=0?txt(cols[i]):""])));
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
 if(cfg.modo==="somente_lista"&&(!c||c.ativo!==true))return null;return {id:mid,nome:n};
}
async function imagem(url){
 if(cache.has(url))return cache.get(url);const task=(async()=>{try{const r=await fetch(url,{redirect:"follow",signal:AbortSignal.timeout(4000)});if(!r.ok)return LOGO;const html=await r.text();for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){if(!/(?:property|name)\s*=\s*["']og:image["']/i.test(tag))continue;const m=tag.match(/content\s*=\s*["']([^"']+)["']/i);if(m){const u=http(new URL(m[1].replace(/&amp;/g,"&"),url).toString());if(u)return u.toString();}}}catch{}return LOGO;})();cache.set(url,task);return task;
}
function cleanDestination(value){
 const u=http(value);if(!u)return "";
 u.hash="";
 for(const key of [...u.searchParams.keys()])if(/^(utm_.+|awc|clickref|gclid|fbclid|msclkid|_ga)$/i.test(key))u.searchParams.delete(key);
 return u.toString();
}
function affiliate(url,mid){const u=http(url);if(!u)return "";if(u.hostname.endsWith("awin1.com"))return u.toString();return "https://www.awin1.com/cread.php?awinmid="+mid+"&awinaffid=750521&clickref=site_ofertas&ued="+encodeURIComponent(u.toString());}
function makeId(mid,url,desc){return "awin_of_"+crypto.createHash("sha256").update(mid+"|"+url+"|"+desc).digest("hex").slice(0,10);}
export async function validarOfertas(rows,programs,rawConfig,opts={}){
 const cfg=clean(rawConfig),now=opts.now||new Date(),day=today(now),getImage=opts.buscarImagem||imagem,stats={lidos:rows.length,expirados:0,naoParceiros:0,invalidos:0,aprovados:0,porLoja:{}},ofertas=[];
 for(const r of rows){const advertiser=txt(r.anunciante),desc=txt(r.descricao),dest=http(r.link);if(!advertiser||!desc||!dest){stats.invalidos++;continue;}
 const expiry=isoDate(r.ate);if(expiry&&expiry<day){stats.expirados++;continue;}const p=parceiro(r,programs,cfg);if(!p){stats.naoParceiros++;continue;}
 const destinoLimpo=cleanDestination(dest.toString());
 const noPrice=txt(r.valor_de)==="-"||txt(r.valor_para)==="-",original=noPrice?0:(num(r.valor_de)??0),current=noPrice?0:(num(r.valor_para)??0),discount=original>current&&current>0?Math.round((1-current/original)*100):0;
 ofertas.push({id:makeId(p.id,destinoLimpo,desc),rede:"awin",anunciante:p.nome,titulo:desc.slice(0,180),marca:"",descricao:desc,categoria:txt(r.setor)||"Ofertas e Promoções",imagem_url:await getImage(destinoLimpo),preco_original:original,preco_atual:current,desconto_percentual:discount,comissao_estimada:"",link_afiliado:affiliate(destinoLimpo,p.id),sub_id:"site_ofertas",atualizado_em:now.toISOString()});
 stats.aprovados++;stats.porLoja[p.nome]=(stats.porLoja[p.nome]||0)+1;}
 return {ofertas,stats};
}
async function apiJson(url,token){const r=await fetch(url,{headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error("Awin HTTP "+r.status);return r.json();}
async function atualizarConfig(programs){
 let c;try{c=clean(JSON.parse(await fs.readFile(CONFIG,"utf8")));}catch(e){if(e.code!=="ENOENT")throw e;c=clean();}
 for(const p of programs){const id=String(p.id),old=c.anunciantes.find(x=>String(x.merchant_id)===id),d=domain(p);if(old){if(!old.nome)old.nome=txt(p.name);if(!old.dominio&&d)old.dominio=d;if(!Array.isArray(old.aliases))old.aliases=[];if(typeof old.ativo!=="boolean")old.ativo=true;}else c.anunciantes.push({merchant_id:id,nome:txt(p.name),ativo:true,aliases:[],dominio:d});}
 await fs.mkdir(path.dirname(CONFIG),{recursive:true});await fs.writeFile(CONFIG,JSON.stringify(c,null,2)+"\n");return c;
}
async function main(){
 const token=txt(process.env.AWIN_TOKEN);if(!token){console.warn("AWIN_TOKEN ausente; ofertas existentes preservadas.");return;}
 let programs;try{const p=await apiJson("https://api.awin.com/publishers/750521/programmes?relationship=joined",token);programs=Array.isArray(p)?p:(p.programmes||p.data||[]);}catch(e){console.warn("API joined indisponível; ofertas anteriores preservadas:",e.message);return;}
 const cfg=await atualizarConfig(programs);let rows=[];const csv=txt(process.env.FEED_AWIN_OFERTAS_CSV_URL);
 if(csv){if(!http(csv))throw Error("URL CSV inválida.");const r=await fetch(csv,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("CSV Awin HTTP "+r.status);rows=mapearCsv(parseCsv(await r.text()));}
 else{try{const p=await apiJson("https://api.awin.com/publishers/750521/promotions",token),list=Array.isArray(p)?p:(p.promotions||p.data||[]);rows=list.map(x=>({setor:x.category||x.type||"Ofertas e Promoções",anunciante:x.advertiserName||x.merchantName||x.advertiser?.name||"",descricao:x.description||x.title||"",ate:x.endDate||x.expiryDate||"",valor_de:"-",valor_para:"-",link:x.url||x.landingPageUrl||x.clickThroughUrl||"",merchant_id:x.advertiserId||x.merchantId||x.advertiser?.id||""}));}catch(e){console.warn("API promotions indisponível; ofertas anteriores preservadas:",e.message);return;}}
 const out=await validarOfertas(rows,programs,cfg);await fs.mkdir(path.dirname(OUTPUT),{recursive:true});await fs.writeFile(OUTPUT,JSON.stringify(out.ofertas,null,2)+"\n");
 console.log("FeedAwin_Ofertas: lidos="+out.stats.lidos+"; expirados="+out.stats.expirados+"; não parceiros/bloqueados="+out.stats.naoParceiros+"; inválidos="+out.stats.invalidos+"; aprovados="+out.stats.aprovados+".");
 for(const [loja,n] of Object.entries(out.stats.porLoja))console.log("Ofertas aprovadas — "+loja+": "+n+".");
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error("Falha no coletor Awin:",e.message);process.exitCode=1;});
