import { authorizeRequest, json } from "../_utils/telegram.js";
const WORKFLOW_URL="https://api.github.com/repos/DBertolani/catalogo-site/actions/workflows/enrich-offer-images.yml/dispatches";
const WORKFLOW_PAGE_URL="https://github.com/DBertolani/catalogo-site/actions/workflows/enrich-offer-images.yml";
export async function onRequestPost(context){
 try{
  await authorizeRequest(context.request,context.env||{});
  const token=String(context.env?.GITHUB_WORKFLOW_TOKEN||"").trim();
  if(!token)return json({ok:false,configured:false,workflow_url:WORKFLOW_PAGE_URL,message:"A atualização automática não está configurada. Você pode iniciar a execução manualmente pelo link abaixo."},200);
  const body=await context.request.json().catch(()=>({}));
  const force=body.force_recheck===true;
  const response=await fetch(WORKFLOW_URL,{method:"POST",headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json","User-Agent":"DEAB-Catalogo-Site/1.0","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({ref:"main",inputs:{force_recheck:force?"true":"false"}}),signal:AbortSignal.timeout(10000)});
  if(response.status!==204){const detail=(await response.text().catch(()=>"")).trim().slice(0,500);const permissionHint=response.status===403&&!/user-agent/i.test(detail)?" Verifique se GITHUB_WORKFLOW_TOKEN possui Actions: write.":"";return json({ok:false,configured:true,workflow_url:WORKFLOW_PAGE_URL,message:"Não foi possível iniciar a atualização automaticamente (HTTP "+response.status+")."+(detail?" Resposta do GitHub: "+detail:"")+permissionHint},200);}
  return json({ok:true,configured:true,dispatched:true,force_recheck:force,workflow_url:WORKFLOW_PAGE_URL,message:"Atualização de imagens iniciada em segundo plano. Leva cerca de 1 a 2 minutos — depois recarregue a fila para ver as novidades."},200);
 }catch(error){const message=error?.message||"Falha ao disparar workflow.";return json({ok:false,configured:true,workflow_url:WORKFLOW_PAGE_URL,message},/autentica|sessão|acesso restrito/i.test(message)?401:200);}
}
