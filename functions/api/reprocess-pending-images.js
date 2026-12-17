import { authorizeRequest, json } from "../_utils/telegram.js";
const WORKFLOW_URL="https://api.github.com/repos/DBertolani/catalogo-site/actions/workflows/enrich-offer-images.yml/dispatches";
export async function onRequestPost(context){
 try{
  await authorizeRequest(context.request,context.env||{});
  const token=String(context.env?.GITHUB_WORKFLOW_TOKEN||"").trim();
  if(!token)return json({ok:false,configured:false,message:"Disparo automático não configurado. Execute o workflow na aba Actions ou cadastre GITHUB_WORKFLOW_TOKEN no Cloudflare Pages."},200);
  const body=await context.request.json().catch(()=>({}));
  const force=body.force_recheck===true;
  const response=await fetch(WORKFLOW_URL,{method:"POST",headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json","User-Agent":"DEAB-Catalogo-Site/1.0","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({ref:"main",inputs:{force_recheck:force?"true":"false"}}),signal:AbortSignal.timeout(10000)});
  if(response.status!==204){const detail=(await response.text().catch(()=>"")).trim().slice(0,500);const permissionHint=response.status===403&&!/user-agent/i.test(detail)?" Verifique se GITHUB_WORKFLOW_TOKEN possui Actions: write.":"";return json({ok:false,configured:true,message:"GitHub recusou o disparo (HTTP "+response.status+")."+(detail?" Resposta do GitHub: "+detail:"")+permissionHint},200);}
  return json({ok:true,configured:true,dispatched:true,force_recheck:force,message:"Workflow disparado no GitHub Actions. O enriquecimento será executado fora do Cloudflare Pages."},200);
 }catch(error){const message=error?.message||"Falha ao disparar workflow.";return json({ok:false,configured:true,message},/autentica|sessão|acesso restrito/i.test(message)?401:200);}
}
