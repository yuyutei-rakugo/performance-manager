let configRequest;
const configKey='yuitei.config.20261125-regions1';
export function loadCloudConfig(){
 if(configRequest)return configRequest;
 try{
  const saved=JSON.parse(localStorage.getItem(configKey));
  if(saved&&Date.now()-saved.time>=0&&Date.now()-saved.time<5*60*1000){
   configRequest=Promise.resolve(saved.config);
   void fetchConfig().catch(()=>{});
   return configRequest;
  }
 }catch{}
 configRequest=fetchConfig().catch(error=>{configRequest=null;throw error});
 return configRequest;
}
function fetchConfig(){
 return fetch('./cloud-config.json',{cache:'no-store'}).then(response=>{
  if(!response.ok)throw Error('保存設定を確認できません。');
  return response.json();
 }).then(config=>{
  if(config.enabled&&config.provider==='apps-script'){
   try{localStorage.setItem(configKey,JSON.stringify({config,time:Date.now()}))}catch{}
  }
  else try{localStorage.removeItem(configKey)}catch{}
  return config;
 });
}
