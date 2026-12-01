import {getStore} from '@netlify/blobs';
import {randomUUID,createHmac,timingSafeEqual} from 'node:crypto';
import defaults from '../../products.json' with {type:'json'};
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const equal=(a,b)=>{const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)};
export default async req=>{try{
 const secret=process.env.MANAGEMENT_PASSWORD;
 const sign=x=>createHmac('sha256',secret).update(x).digest('hex');
 const token=req.headers.get('Authorization')?.replace(/^Bearer /,'')||'';
 const [expiry,sig]=token.split('.');
 const admin=!!secret&&Number(expiry)>Date.now()&&equal(sig,sign(expiry));
 const store=getStore({name:'redline',consistency:'strong'});
 const config=await store.get('config',{type:'json'})||{products:defaults,employees:[]};
 if(req.method==='GET')return reply(config);
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const b=await req.json();
 if(b.action==='login'){if(!secret)return reply({error:'Management password is not configured'},503);if(!equal(b.password,secret))return reply({error:'Incorrect password'},401);const t=String(Date.now()+3600000);return reply({token:t+'.'+sign(t)});}
 if(b.action==='sale'){
 if(!config.employees.includes(b.employee))return reply({error:'Select a valid employee'},400);
 const lines=config.products.filter(p=>Number(b.quantities?.[p.id])>0).map(p=>{const q=Number(b.quantities[p.id]);if(!Number.isInteger(q)||q>p.max)throw Error('Invalid quantity');return {name:p.name,price:p.price,quantity:q,total:p.price*q}});
 if(!lines.length)return reply({error:'Empty sale'},400);
 const discount=({none:0,employee:15,service:50})[b.discountType]??(b.discountType==='custom'?Number(b.custom):NaN);
 if(!Number.isFinite(discount)||discount<0||discount>100)return reply({error:'Invalid discount'},400);
 const subtotal=lines.reduce((s,l)=>s+l.total,0),total=Math.round(subtotal*(100-discount))/100;
 const sale={id:randomUUID(),date:new Date().toISOString(),employee:b.employee,lines,subtotal,discount,total};await store.setJSON('sale/'+sale.id,sale);return reply(sale);
 }
 if(!admin)return reply({error:'Management login required'},401);
 if(b.action==='save'){
 if(!Array.isArray(b.products)||!Array.isArray(b.employees)||b.products.length>500||b.employees.length>500)return reply({error:'Invalid configuration'},400);
 const products=b.products.map(p=>{if(!['Cosmetics','After Market','Misc','Kits'].includes(p.category)||!String(p.name).trim()||!Number.isFinite(p.price)||p.price<0||!Number.isInteger(p.max)||p.max<1||p.max>999)throw Error('Invalid product');return {id:String(p.id),name:String(p.name).slice(0,120),category:p.category,price:Math.round(p.price*100)/100,max:p.max}});
 if(new Set(products.map(p=>p.id)).size!==products.length)throw Error('Duplicate product ID');
 const employees=[...new Set(b.employees.map(x=>String(x).trim().slice(0,100)).filter(Boolean))];await store.setJSON('config',{products,employees});return reply({products,employees});}
 if(b.action==='history'){const sales=[];for await(const page of store.list({prefix:'sale/',paginate:true})){for(const item of page.blobs){const sale=await store.get(item.key,{type:'json'});if(sale)sales.push(sale)}}return reply(sales.sort((a,b)=>b.date.localeCompare(a.date)));}
 return reply({error:'Unknown action'},400);
 }catch(e){return reply({error:'Request failed. Check inputs or server configuration.'},500)}};
