import {db as database} from "./db";
import {getChatGPTUser,admin} from "./auth";
const env=process.env;
export const dynamic="force-dynamic";
const json=(x:any,status=200)=>Response.json(x,{status,headers:{"Cache-Control":"no-store"}});
const db=()=>database;
const all=async(q:string,...v:any[])=>(await db().prepare(q).bind(...v).all()).results;
const one=async(q:string,...v:any[])=>db().prepare(q).bind(...v).first();
const run=async(q:string,...v:any[])=>db().prepare(q).bind(...v).run();
const str=(x:any,n=200)=>typeof x==="string"?x.slice(0,n):"";
const uuid=()=>crypto.randomUUID();
async function encryptionKey(){const raw=(env as any).CUSTOMER_ENCRYPTION_KEY;if(!raw)throw Error("Customer encryption unavailable");return crypto.subtle.importKey("raw",new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))),"AES-GCM",false,["encrypt","decrypt"])}
async function encrypt(value:string){const iv=crypto.getRandomValues(new Uint8Array(12));const data=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},await encryptionKey(),new TextEncoder().encode(value)));return "enc:"+btoa(String.fromCharCode(...iv,...data))}
async function decrypt(value:string){if(!value.startsWith("enc:"))return value;const raw=Uint8Array.from(atob(value.slice(4)),c=>c.charCodeAt(0));return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:raw.slice(0,12)},await encryptionKey(),raw.slice(12)))}
async function privateOrders(){return Promise.all((await all("SELECT * FROM orders ORDER BY created DESC")).map(async o=>({...o,address:await decrypt(o.address)})))}
async function privateCustomers(){return Promise.all((await all("SELECT * FROM customers ORDER BY created DESC")).map(async c=>({...c,name:await decrypt(c.name),email:await decrypt(c.email),phone:await decrypt(c.phone)})))}

const samples=[
["cedar","Cedar Veil","Woody","Cedar, amber, vetiver","A quiet, warm wood fragrance with a mineral finish.","100 ml",245,20,"/scents/cedar.jpg"],
["rose","Rose Solstice","Floral","Rose, pink pepper, musk","A radiant rose lifted by delicate spice.","100 ml",265,18,"/scents/rose.jpg"],
["oud","Oud Nocturne","Oud","Oud, saffron, amber","Rich oud and golden spice with a deep smoky trail.","100 ml",345,12,"/scents/oud.jpg"],
["citrus","Citrus Air","Fresh","Bergamot, lemon, neroli","A bright, effortless citrus composition.","100 ml",195,24,"/scents/citrus.jpg"],
["blanc","Blanc Petal","Floral","Jasmine, white musk, pear","Soft white petals and a clean musk base.","100 ml",225,15,"/scents/blanc.jpg"],
["vanilla","Vanilla Dusk","Amber","Vanilla, tonka, sandalwood","A velvety amber scent with a warm vanilla finish.","100 ml",295,15,"/scents/vanilla.jpg"]
];
async function seed(){await db().batch(samples.map(p=>db().prepare("INSERT OR IGNORE INTO products(id,name,family,notes,description,size,price,stock,image) VALUES(?,?,?,?,?,?,?,?,?)").bind(...p)));await run("INSERT OR IGNORE INTO settings(key,value) VALUES('catalogue_initialized','1')")}
async function owner(){return admin()}
const allowed=new Set(["page_view","product_view","search","wishlist","add_cart","remove_cart","checkout","purchase","heartbeat","click","scroll"]);
const safePage=(v:any)=>str(v,90).replace(/[^a-zA-Z0-9/_-]/g,"");
const safeId=(v:any)=>/^[a-f0-9-]{36}$/i.test(str(v))?str(v):"";
export async function GET(req:Request){try{
const u=new URL(req.url), action=u.searchParams.get("action")||"products";
if(action==="products"){if(!await one("SELECT value FROM settings WHERE key='catalogue_initialized'"))await seed();return json(await all("SELECT * FROM products WHERE active=1 ORDER BY rowid"))}
if(action==="track"){const user=await getChatGPTUser();if(!user)return json({error:"Sign in required"},401);const order=await one("SELECT id,status,courier,tracking,created,amount,items FROM orders WHERE id=? AND user_id=?",str(u.searchParams.get("id")),user.userId);return order?json(order):json({error:"Order not found"},404)}
if(!await owner())return json({error:"Admin access required"},403);
if(action==="admin"){if(!await one("SELECT value FROM settings WHERE key='catalogue_initialized'"))await seed();const days=Math.max(1,Math.min(365,Number(u.searchParams.get("days"))||30)),since=Date.now()-days*86400000;return json({products:await all("SELECT * FROM products ORDER BY rowid"),orders:await privateOrders(),customers:await privateCustomers(),events:await all("SELECT * FROM events WHERE ts>=? ORDER BY ts DESC LIMIT 15000",since),settings:await all("SELECT * FROM settings WHERE key!='catalogue_initialized'")})}
return json({error:"Unknown request"},404);
}catch(e){return json({error:"Unable to load data"},500)}}
export async function POST(req:Request){try{
const origin=req.headers.get("origin");if(origin&&origin!==new URL(req.url).origin)return json({error:"Invalid origin"},403);
const b=await req.json() as any, a=b.action;
if(a==="event"){if(b.consent!==true||!allowed.has(b.kind)||b.kind==="purchase"||!safeId(b.visitor)||!safeId(b.session)||!safeId(b.id))return json({error:"Invalid event"},400);
const detail=b.kind==="click"||b.kind==="scroll"?str(b.detail,40):b.kind==="search"?str(b.detail,80).replace(/[^\p{L}\p{N} -]/gu,"").replace(/\d{5,}/g,"[redacted]"):"";
await run("INSERT OR IGNORE INTO events(id,visitor,session,kind,page,product,detail,duration,source,campaign,device,country,ts) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",b.id,b.visitor,b.session,b.kind,safePage(b.page),str(b.product,100),detail,Math.max(0,Math.min(30,Number(b.duration)||0)),str(b.source,60),str(b.campaign,100),str(b.device,40),str(req.headers.get("cf-ipcountry"),4),Date.now());return json({ok:true})}
if(a==="forget"){const v=safeId(b.visitor);if(v){await run("DELETE FROM events WHERE visitor=?",v);await run("UPDATE customers SET visitor=NULL WHERE visitor=?",v)}return json({ok:true})}
if(a==="checkout"){const user=await getChatGPTUser();if(!user)return json({error:"Sign in required"},401);const name=str(b.name),email=str(b.email),phone=str(b.phone),address=str(b.address,800);if(!name||!email.includes("@")||!phone||!address||!Array.isArray(b.items)||!b.items.length||b.items.length>30)return json({error:"Complete all checkout fields"},400);
const qtys=new Map<string,number>();for(const entry of b.items){const id=str(entry.id),qty=Number(entry.qty);if(!Number.isInteger(qty)||qty<1||qty>20)return json({error:"Invalid quantity"},400);qtys.set(id,(qtys.get(id)||0)+qty)}
const items=[]; for(const [id,qty] of qtys){const p=await one("SELECT * FROM products WHERE active=1 AND id=?",id);if(!p||p.stock<qty)return json({error:"Product unavailable or insufficient stock"},409);items.push({id,name:p.name,price:p.price,qty})}
const customer=uuid(),order="AS-"+uuid().slice(0,8).toUpperCase(),amount=items.reduce((n,p)=>n+p.price*p.qty,0),v=b.analytics===true?safeId(b.visitor):"",now=Date.now();
const statements=items.map(p=>db().prepare("UPDATE products SET stock=stock-? WHERE id=?").bind(p.qty,p.id));
statements.push(db().prepare("INSERT INTO customers(id,user_id,name,email,phone,marketing,visitor,created) VALUES(?,?,?,?,?,?,?,?)").bind(customer,user.userId,await encrypt(name),await encrypt(email),await encrypt(phone),b.marketing===true?1:0,v||null,now),db().prepare("INSERT INTO orders(id,customer,user_id,items,amount,address,status,created) VALUES(?,?,?,?,?,?,?,?)").bind(order,customer,user.userId,JSON.stringify(items),amount,await encrypt(address),"Confirmed",now));
if(v&&safeId(b.session))statements.push(db().prepare("INSERT INTO events(id,visitor,session,kind,page,detail,ts) VALUES(?,?,?,?,?,?,?)").bind(uuid(),v,b.session,"purchase","/checkout",order,now));
await db().batch(statements);return json({id:order,amount})}
if(!await owner())return json({error:"Admin access required"},403);
if(a==="product"){const p=b.product||{},name=str(p.name),price=Number(p.price),stock=Number(p.stock),id=str(p.id)||uuid();if(!name||!Number.isFinite(price)||price<0||!Number.isInteger(stock)||stock<0)return json({error:"Enter valid product details"},400);const image=str(p.image,700);if(image&&!/^https:\/\/|^\/scents\//.test(image))return json({error:"Use HTTPS image URL"},400);await run("INSERT INTO products(id,name,family,notes,description,size,price,stock,image,active) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,family=excluded.family,notes=excluded.notes,description=excluded.description,size=excluded.size,price=excluded.price,stock=excluded.stock,image=excluded.image,active=excluded.active",id,name,str(p.family),str(p.notes,600),str(p.description,1200),str(p.size),price,stock,image,p.active===0?0:1);return json({ok:true})}
if(a==="order"){const statuses=["Confirmed","Processing","Packed","Shipped","Out for delivery","Delivered","Cancelled","Returned"];if(!statuses.includes(b.status))return json({error:"Invalid status"},400);await run("UPDATE orders SET status=?,courier=?,tracking=? WHERE id=?",b.status,str(b.courier),str(b.tracking),str(b.id));return json({ok:true})}
if(a==="setting"){await run("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",str(b.key,80),str(b.value,500));return json({ok:true})}
if(a==="retention"){const days=Math.max(1,Math.min(365,Number(b.days)||90));await run("DELETE FROM events WHERE ts<?",Date.now()-days*86400000);return json({ok:true})}
return json({error:"Unknown request"},400);
}catch(e){return json({error:"Operation failed. Check your data or stock and try again."},500)}}
