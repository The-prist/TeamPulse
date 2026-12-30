// Offline rehearsal for the disposable Compose installation only.
// The dump never leaves the MySQL container. This is not a durable backup.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {containerId,run} from './local-docker.mjs'

const db=containerId('mysql')
assert.equal(run('inspect','--format','{{.State.Health.Status}}',db),'healthy')
const script=`
set -eu
umask 077
test "$MYSQL_DATABASE" = tp_qa_graduation
test "$MYSQL_USER" = tp_ai
export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"
src=tp_qa_graduation
dir=$(mktemp -d /tmp/tpdrill.XXXXXXXXXX)
dst=tp_restore_$(basename "$dir" | cut -d. -f2)
case "$dst" in *[!a-zA-Z0-9_]*) exit 2;; esac
created=no
cleanup(){
  rm -f "$dir/snapshot.sql" "$dir/restored.sql" "$dir/before" "$dir/after"
  rmdir "$dir"
  if test "$created" = yes; then mysql -uroot -e "DROP DATABASE $dst"; fi
}
trap cleanup EXIT
trap 'exit 1' INT TERM
dump(){
  mysqldump -uroot --single-transaction --hex-blob --no-tablespaces --set-gtid-purged=OFF --skip-comments --order-by-primary --skip-extended-insert "$@"
}
dump "$src" > "$dir/snapshot.sql"
mysql -uroot -e "CREATE DATABASE $dst CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
created=yes
mysql -uroot "$dst" < "$dir/snapshot.sql"
# Compare the transactional snapshot itself. A second read of the live source may
# have newer uploads. Both dumps use identical table and primary-key ordering.
dump "$dst" > "$dir/restored.sql"
grep '^INSERT INTO .library_' "$dir/snapshot.sql" > "$dir/before"
grep '^INSERT INTO .library_' "$dir/restored.sql" > "$dir/after"
a=$(sha256sum "$dir/before")
b=$(sha256sum "$dir/after")
test "\${a%% *}" = "\${b%% *}" || exit 55
mysql -uroot -NB "$dst" -e "SELECT (SELECT COUNT(*) FROM library_item WHERE original IS NOT NULL), (SELECT COUNT(*) FROM library_passage), (SELECT COUNT(*) FROM library_version), (SELECT COUNT(*) FROM library_embedding), COUNT(*), SUM(table_name LIKE 'library_%') FROM information_schema.tables WHERE table_schema=DATABASE();"
`
const rows=[]
for(let round=1;round<=3;round++){
  const start=Date.now()
  const result=spawnSync('docker',['exec','-i',db,'sh','-s'],{input:script,encoding:'utf8',windowsHide:true,timeout:180000})
  assert.equal(result.status,0,'Restore or comparison failed. Check MySQL tools, free space and concurrent edits.')
  const [files,passages,versions,embeddings,tables,libraryTables]=result.stdout.trim().split(/\s+/).map(Number)
  assert(files>0&&passages>0&&tables>=6&&libraryTables>=6,'Load nonempty fixtures first')
  rows.push({round,files,passages,versions,embeddings,tables,libraryTables,elapsedMs:Date.now()-start})
}
console.log(JSON.stringify(rows,null,2))
