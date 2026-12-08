// Endpoint isolado da Fase 1 — busca multi-rede DEAB.
const CORS = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"Content-Type, Authorization"};
const CACHE = {"Cache-Control":"public, max-age=300"};
const FIELDS = ["id","rede","anunciante","titulo","categoria","imagem_url","preco_original","preco_atual","desconto_percentual","comissao_estimada","link_afiliado","sub_id","atualizado_em"];
const response = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8",...CORS,...CACHE}});
const text = (v,f="") => v == null ? f : String(v).trim();
function num(v){if(v==null||v==="")return null;const n=typeof v==="number"?v:Number(String(v).replace(/[^\d,.-]/g,"").replace(",","."));return Number.isFinite(n)?n:null;}
function normalize(p={}){
 const original=num(p.preco_original??p.preco_de), current=num(p.preco_atual??p.preco??p.preco_por);
 let discount=num(p.desconto_percentual??p.desconto);
 if(discount==null&&original>0&&current!=null)discount=Math.round((1-current/original)*100);
 return {id:text(p.id ?? p.produto_id_externo ?? p.product_id),rede:text(p.rede??p.network??p.loja_rede,"awin").toLowerCase(),
 anunciante:text(p.anunciante??p.loja??p.lojaParceira??p.merchant,"Parceiro"),
 titulo:text(p.titulo??p.nome??p.title),categoria:text(p.categoria??p.category,"Outros"),
 imagem_url:text(p.imagem_url??p.imagem??p.image_url),preco_original:original,preco_atual:current,
 desconto_percentual:discount,comissao_estimada:text(p.comissao_estimada??p.comissao??p.commission),
 link_afiliado:text(p.link_afiliado??p.linkAfiliado??p.link??p.url),sub_id:text(p.sub_id??p.subId,"site_ofertas"),
 atualizado_em:text(p.atualizado_em??p.updated_at??p.data_atualizacao,new Date(0).toISOString())};
}
async function asset(context,path){
 try{if(!context.env?.ASSETS?.fetch)return[];const res=await context.env.ASSETS.fetch(new Request(new URL(path,"https://deab-assets.local")));
 if(!res.ok)return[];const data=await res.json();return Array.isArray(data)?data:Array.isArray(data.produtos)?data.produtos:[];}
 catch(e){console.warn("Falha no asset "+path,e?.message||e);return[];}
}
async function supabase(env){
 if(!env?.SUPABASE_URL||!env?.SUPABASE_ANON_KEY)return{items:[],active:false};
 try{const url=new URL(env.SUPABASE_URL.replace(/\/$/,"")+"/rest/v1/ofertas");url.searchParams.set("ativo","eq.true");url.searchParams.set("select","*");
 const res=await fetch(url,{headers:{apikey:env.SUPABASE_ANON_KEY,Authorization:"Bearer "+env.SUPABASE_ANON_KEY,"Accept-Profile":"afiliados"}});
 if(!res.ok){console.warn("Supabase HTTP",res.status);return{items:[],active:false};}
 const data=await res.json();return{items:Array.isArray(data)?data:[],active:true};}
 catch(e){console.warn("Supabase indisponível",e?.message||e);return{items:[],active:false};}
}
export async function onRequestOptions(){return new Response(null,{status:204,headers:{...CORS,...CACHE}});}
export async function onRequestGet(context){
 const url=new URL(context.request.url), norm=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
 const q=norm(url.searchParams.get("q")), rede=(url.searchParams.get("rede")||"todas").toLowerCase(), categoria=norm(url.searchParams.get("categoria"));
 const rawLimit=parseInt(url.searchParams.get("limite")||"50",10), limite=Number.isFinite(rawLimit)?Math.min(200,Math.max(1,rawLimit)):50;
 const [db,destaques,amostra]=await Promise.all([supabase(context.env),asset(context,"/data/destaques.json"),asset(context,"/data/amostra-v2.json")]);
 const staticItems=destaques.length?destaques:amostra, map=new Map();
 for(const raw of [...staticItems,...db.items]){const p=normalize(raw);if(p.id&&p.titulo)map.set(p.id,p);}
 const produtos=[...map.values()].filter(p=>{
 const hay=norm([p.titulo,p.anunciante,p.categoria,p.rede].join(" "));
 return (!q||hay.includes(q))&&(!rede||rede==="todas"||p.rede===rede)&&(!categoria||norm(p.categoria)===categoria);
 }).slice(0,limite).map(p=>Object.fromEntries(FIELDS.map(k=>[k,p[k]])));
 const fontes=[];if(db.active)fontes.push("supabase");if(staticItems.length)fontes.push(destaques.length?"destaques-json":"amostra-v2-json");
 return response({ok:true,total:produtos.length,fontes_ativas:fontes,produtos});
}
