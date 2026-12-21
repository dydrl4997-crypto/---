"""Independent-process backup/readback experiment on a private runner filesystem.
Do not point at the production or immutable original archive. No remote persistence.
"""
import argparse,hashlib,json,os,pathlib,shutil,sqlite3,tempfile
P=pathlib.Path

def digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def verify(p):
    c=sqlite3.connect(p.resolve().as_uri()+'?mode=ro',uri=True)
    try:
        if c.execute('pragma integrity_check').fetchone()!=('ok',):raise ValueError('BACKUP_INTEGRITY')
        if c.execute('select schema from dark_active_store').fetchone()!=('dark-active-research-v1',):raise ValueError('BACKUP_NOT_ACTIVE_DB')
        runs=c.execute('select run_id,as_of,sha256 from live_runs order by as_of').fetchall()
        if not runs:raise ValueError('BACKUP_EMPTY')
        receipts=c.execute('select run_id,report_sha256,state_sha256,as_of from scanner_link_receipts order by as_of').fetchall()
        return {'runs':runs,'receipts':receipts}
    finally:c.close()

def backup(source,backup,restored):
    source,backup,restored=map(P,(source,backup,restored))
    if len({x.resolve() for x in (source,backup,restored)})!=3 or backup.exists() or restored.exists() or source.is_symlink():raise ValueError('BACKUP_TARGET')
    before=digest(source);old=verify(source)
    with tempfile.TemporaryDirectory(prefix='dark-backup-',dir=backup.parent) as td:
        tmp=P(td)/'backup.sqlite'
        a=sqlite3.connect(source.resolve().as_uri()+'?mode=ro',uri=True);b=sqlite3.connect(tmp)
        try:a.backup(b)
        finally:a.close();b.close()
        if verify(tmp)!=old or digest(source)!=before:raise ValueError('BACKUP_MISMATCH')
        os.link(tmp,backup)
    sha=digest(backup);shutil.copyfile(backup,restored)
    if digest(restored)!=sha or verify(restored)!=old:raise ValueError('RESTORE_MISMATCH')
    return {'mode':'LOCAL_PROCESS_REOPEN','beforeSha256':before,'backupSha256':sha,'backupBytes':backup.stat().st_size,'restoredSha256':sha,'priorRun':old['runs'][-1][0],'remoteDurabilityVerified':False}
if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('source');p.add_argument('backup');p.add_argument('restored');a=p.parse_args();print(json.dumps(backup(a.source,a.backup,a.restored),separators=(',',':')))
