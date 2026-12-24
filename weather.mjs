// Bounded Taiwan-only model weather. Official CWA warnings remain separate.
export function validTaiwanPoint(lat,lon){return Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=21.5&&lat<=26.6&&lon>=117.8&&lon<=123.3;}
export function parseWeather(data){
  const c=data?.current;
  if(!c||!Number.isFinite(c.temperature_2m)||!Number.isFinite(c.wind_speed_10m)||!Number.isFinite(c.precipitation)||!Number.isFinite(Date.parse(c.time)))throw Error('Invalid weather');
  return {time:c.time,temperatureC:c.temperature_2m,windKmh:c.wind_speed_10m,precipitationMm:c.precipitation,weatherCode:c.weather_code,source:'Open-Meteo model data'};
}
export async function handleWeather(req,res){
  const url=new URL(req.url,'http://localhost');
  if(url.pathname!=='/api/weather')return false;
  res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET'){res.writeHead(405).end('{}');return true;}
  const lat=Number(url.searchParams.get('lat')),lon=Number(url.searchParams.get('lon'));
  if(!url.searchParams.has('lat')||!url.searchParams.has('lon')||!validTaiwanPoint(lat,lon)){res.writeHead(400).end(JSON.stringify({error:'Choose a Taiwan location'}));return true;}
  const upstream=new URL('https://api.open-meteo.com/v1/forecast');
  upstream.search=new URLSearchParams({latitude:lat.toFixed(3),longitude:lon.toFixed(3),current:'temperature_2m,precipitation,wind_speed_10m,weather_code',timezone:'Asia/Taipei',forecast_days:'1'}).toString();
  try{
    const response=await fetch(upstream,{signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const value=parseWeather(await response.json());
    res.writeHead(200).end(JSON.stringify(value));
  }catch{res.writeHead(503).end(JSON.stringify({error:'Weather unavailable'}));}
  return true;
}
