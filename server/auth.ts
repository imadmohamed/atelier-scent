import {createHmac,timingSafeEqual,randomUUID} from "node:crypto";
import {AsyncLocalStorage} from "node:async_hooks";
import type {Request,Response} from "express";
const context=new AsyncLocalStorage<{req:Request,res:Response}>();
export const withRequest=(req:Request,res:Response,fn:()=>void)=>context.run({req,res},fn);
const sign=(v:string)=>createHmac("sha256",process.env.SESSION_SECRET!).update(v).digest("base64url");
function equal(a:string,b:string){const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb)}
function read(name:string){const c=context.getStore()?.req.headers.cookie?.split(";").map(s=>s.trim()).find(s=>s.startsWith(name+"="))?.slice(name.length+1);if(!c)return "";const i=c.lastIndexOf(".");if(i<0)return "";const value=c.slice(0,i);return equal(sign(value),c.slice(i+1))?value:""}
function set(name:string,v:string,maxAge:number){context.getStore()?.res.cookie(name,v+"."+sign(v),{httpOnly:true,sameSite:"strict",secure:process.env.NODE_ENV==="production",maxAge,path:"/"})}
export function admin(){const value=read("as_admin");return /^admin:\d+$/.test(value)&&Number(value.split(":")[1])>Date.now()}
export function login(password:unknown){if(typeof password!=="string"||!process.env.ADMIN_PASSWORD||!equal(password,process.env.ADMIN_PASSWORD))return false;set("as_admin","admin:"+(Date.now()+8*3600000),8*3600000);return true}
export function logout(){context.getStore()?.res.clearCookie("as_admin",{path:"/"})}
export async function getChatGPTUser(){let id=read("as_customer");if(!id){id=randomUUID();set("as_customer",id,365*86400000)}return {userId:id,email:""}}
