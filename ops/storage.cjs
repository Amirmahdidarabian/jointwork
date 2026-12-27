const {Client} = require('pg');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {spawn} = require('node:child_process');
const {once} = require('node:events');

const dir = path.resolve('.jointwork-data');
const file = path.join(dir,'db.json');
const password = name => fs.readFileSync('/run/secrets/jw_' + name,'utf8').trim();
const connect = async (host, user) => {
  const client = new Client({host, database:'jointwork', user:'jw_' + user,
    password:password(user), connectionTimeoutMillis:10000});
  await client.connect();
  return client;
};

async function migrate(db) {
  const raw = fs.readFileSync(file,'utf8');
  const data = JSON.parse(raw);
  for (const key of ['users','projects','tasks']) assert.ok(Array.isArray(data[key]), key);
  await db.query('BEGIN');
  await db.query(`CREATE TABLE IF NOT EXISTS jointwork_state(
    id integer PRIMARY KEY CHECK(id=1), revision bigint NOT NULL DEFAULT 0,
    payload json NOT NULL CHECK(json_typeof(payload)='object'))`);
  await db.query('LOCK TABLE jointwork_state IN EXCLUSIVE MODE');
  await db.query('INSERT INTO jointwork_state(id,payload) VALUES(1,$1) ON CONFLICT DO NOTHING',[raw]);
  const {rows:[row]} = await db.query('SELECT payload::text AS original,payload FROM jointwork_state');
  assert.ok(row.original === raw, 'Destination differs, refusing overwrite');
  assert.ok(require('node:util').isDeepStrictEqual(row.payload,data),'Data verification failed');
  assert.ok(fs.readFileSync(file,'utf8') === raw,'Source changed');
  await db.query('GRANT SELECT, UPDATE(payload,revision) ON jointwork_state TO jw_app');
  await db.query('COMMIT');
  console.log('Verified migration',Object.keys(data).length,'fields');
}

async function backup(source, target) {
  const {rows:[snapshot]} = await source.query('SELECT revision,payload::text AS body FROM jointwork_state WHERE id=1');
  assert.ok(snapshot,'Empty primary');
  await target.query('BEGIN');
  await target.query(`CREATE TABLE IF NOT EXISTS snapshots(
    id bigserial PRIMARY KEY, taken timestamptz DEFAULT now(), revision bigint NOT NULL,
    payload json NOT NULL, digest text);
    CREATE TABLE IF NOT EXISTS assets(
    snapshot bigint REFERENCES snapshots ON DELETE CASCADE, part integer, content bytea NOT NULL,
    PRIMARY KEY(snapshot,part))`);
  await target.query('LOCK TABLE snapshots IN EXCLUSIVE MODE');
  const {rows:[{id}]} = await target.query('INSERT INTO snapshots(revision,payload) VALUES($1,$2) RETURNING id',[snapshot.revision,snapshot.body]);
  const tar = spawn('tar',['-czf','-','-C',dir,'.'],{stdio:['ignore','pipe','inherit']});
  const done = once(tar,'close');
  const hash = createHash('sha256').update(snapshot.body);
  let part = 0;
  try {
    for await (const chunk of tar.stdout) {
      hash.update(chunk);
      await target.query('INSERT INTO assets VALUES($1,$2,$3)',[id,part++,chunk]);
    }
    assert.equal((await done)[0],0);
  } finally { tar.kill(); }
  const {rows:[current]} = await source.query('SELECT revision FROM jointwork_state WHERE id=1');
  assert.equal(current.revision,snapshot.revision,'Concurrent write, retry backup');
  await target.query('UPDATE snapshots SET digest=$1 WHERE id=$2',[hash.digest('hex'),id]);
  const {rows:[saved]} = await target.query('SELECT payload::text AS body,digest FROM snapshots WHERE id=$1',[id]);
  const check = createHash('sha256').update(saved.body);
  for (let i=0; i<part; i++) {
    const {rows:[item]} = await target.query('SELECT content FROM assets WHERE snapshot=$1 AND part=$2',[id,i]);
    check.update(item.content);
  }
  assert.equal(check.digest('hex'),saved.digest);
  await target.query('DELETE FROM snapshots WHERE id IN (SELECT id FROM snapshots ORDER BY id DESC OFFSET 14)');
  await target.query('COMMIT');
  console.log('Backup verified',id,'revision',snapshot.revision);
}

async function restore(target, id, out) {
  assert.match(id,/^[1-9][0-9]*$/);
  const {rows:[row]} = await target.query('SELECT payload::text AS body,digest FROM snapshots WHERE id=$1',[id]);
  assert.ok(row,'Unknown backup');
  fs.mkdirSync(out,{mode:0o700});
  const hash = createHash('sha256').update(row.body);
  const archive = path.join(out,'files.tar.gz');
  const fd = fs.openSync(archive,'wx',0o600);
  try {
    for (let part=0; ;part++) {
      const {rows:[item]} = await target.query('SELECT content FROM assets WHERE snapshot=$1 AND part=$2',[id,part]);
      if (!item) break;
      hash.update(item.content);
      fs.writeFileSync(fd,item.content);
    }
  } finally { fs.closeSync(fd); }
  assert.equal(hash.digest('hex'),row.digest);
  fs.writeFileSync(path.join(out,'db.json'),row.body,{flag:'wx',mode:0o600});
  console.log('Verified export',id);
}

async function main([command,id,out]) {
  const clients = [];
  try {
    if(command === 'migrate') {
      const db = await connect('jw-primary','owner');
      clients.push(db);
      const secret = password('app');
      assert.match(secret,/^[a-f0-9]{64}$/);
      const role = await db.query("SELECT 1 FROM pg_roles WHERE rolname='jw_app'");
      if (!role.rowCount) await db.query("CREATE ROLE jw_app LOGIN PASSWORD '" + secret + "'");
      await migrate(db);
      return;
    }
    const target = await connect('jw-backup','archive');
    clients.push(target);
    if(command === 'restore') return await restore(target,id,out);
    if(command === 'list') return console.table((await target.query('SELECT id,taken,revision FROM snapshots ORDER BY id DESC')).rows);
    if(command !== 'backup') throw new Error('Invalid command');
    const source = await connect('jw-primary','app');
    clients.push(source);
    await backup(source,target);
  } finally {
    await Promise.all(clients.map(c=>c.end()));
  }
}
if (require.main === module) main(process.argv.slice(2)).catch(error=>{
  console.error(error.code || error.name, 'Storage job failed');
  process.exitCode = 1;
});
module.exports = {migrate,backup,restore};
