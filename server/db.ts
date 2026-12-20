import pg from "pg";
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:5,connectionTimeoutMillis:10000});
pg.types.setTypeParser(20,v=>Number(v));
function sql(q:string){let i=0;const ignore=q.startsWith("INSERT OR IGNORE INTO");return q.replace("INSERT OR IGNORE INTO","INSERT INTO").replace(/ORDER BY rowid/g,"ORDER BY id").replace(/\?/g,()=>"$"+(++i))+(ignore?" ON CONFLICT DO NOTHING":"")}
export const db={
 prepare(q:string){return {bind(...v:any[]){return {q:sql(q),v,async all(){return {results:(await pool.query(sql(q),v)).rows}},async first(){return (await pool.query(sql(q),v)).rows[0]??null},async run(){return pool.query(sql(q),v)}}}}},
 async batch(s:any[]){const client=await pool.connect();try{await client.query("BEGIN");for(const statement of s)await client.query(statement.q,statement.v);await client.query("COMMIT")}catch(e){await client.query("ROLLBACK");throw e}finally{client.release()}}
};
export async function initialize(){await pool.query(`
CREATE TABLE IF NOT EXISTS products(id text PRIMARY KEY,name text NOT NULL,family text NOT NULL,notes text NOT NULL,description text NOT NULL,size text NOT NULL,price double precision NOT NULL,stock integer NOT NULL CHECK(stock>=0),image text NOT NULL,active integer NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS events(id text PRIMARY KEY,visitor text NOT NULL,session text NOT NULL,kind text NOT NULL,page text NOT NULL,product text,detail text,duration integer NOT NULL DEFAULT 0,source text,campaign text,device text,country text,ts bigint NOT NULL);
CREATE TABLE IF NOT EXISTS customers(id text PRIMARY KEY,user_id text NOT NULL,name text NOT NULL,email text NOT NULL,phone text NOT NULL,marketing integer NOT NULL DEFAULT 0,visitor text,created bigint NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id text PRIMARY KEY,customer text NOT NULL,user_id text NOT NULL,items text NOT NULL,amount double precision NOT NULL,address text NOT NULL,status text NOT NULL,courier text NOT NULL DEFAULT '',tracking text NOT NULL DEFAULT '',created bigint NOT NULL);
CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY,value text NOT NULL);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id);
`)}
export async function health(){await pool.query("SELECT 1")}
export async function shutdown(){await pool.end()}
