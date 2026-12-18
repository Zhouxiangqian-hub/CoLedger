"""Stream a transaction-consistent MySQL backup to a compressed SQL file."""
import os
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path

from .database import engine


def _option(value:str)->str:
    return str(value or '').replace('\\','\\\\').replace('\n','\\n').replace('"','\\"')


def backup():
    if engine.url.get_backend_name()!='mysql':
        raise SystemExit('This command backs up MySQL only. Use SQLite online backup API or copy the database file after stopping the app.')
    directory=Path(os.getenv('BACKUP_DIR',str(Path.home()/'coledger-backups'))).expanduser()
    directory.mkdir(parents=True,exist_ok=True,mode=0o700)
    os.chmod(directory,0o700)
    target=directory/f"coledger-{datetime.now().strftime('%Y%m%d-%H%M%S')}.sql.gz"
    fd,defaults=tempfile.mkstemp(prefix='coledger-mysql-',suffix='.cnf')
    try:
        os.fchmod(fd,0o600)
        with os.fdopen(fd,'w') as f:
            f.write('[client]\n')
            for k,v in {'user':engine.url.username,'password':engine.url.password,'host':engine.url.host or '127.0.0.1','port':engine.url.port or 3306,'protocol':'TCP'}.items():
                f.write(f'{k}="{_option(v)}"\n')
        command=[os.getenv('MYSQLDUMP_BIN','mysqldump'),f'--defaults-extra-file={defaults}',
                 '--single-transaction','--no-tablespaces','--skip-lock-tables','--skip-add-locks',
                 '--skip-flush-logs','--skip-column-statistics','--set-gtid-purged=OFF','--quick',
                 '--routines','--events','--triggers',engine.url.database]
        backup_fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        with tempfile.TemporaryFile() as errlog, os.fdopen(backup_fd,'wb') as output:
            proc=subprocess.Popen(command,stdout=subprocess.PIPE,stderr=errlog)
            gz=subprocess.Popen(['gzip','-c'],stdin=proc.stdout,stdout=output)
            proc.stdout.close()
            source_code=proc.wait()
            compress_code=gz.wait()
            errlog.seek(0); error=errlog.read()
        if source_code or compress_code:
            target.unlink(missing_ok=True)
            raise RuntimeError(error.decode(errors='replace')[-2000:] or f'mysqldump failed ({source_code}), gzip failed ({compress_code})')
        os.chmod(target,0o600)
        print(f'Backup written: {target} ({target.stat().st_size:,} bytes)')
    finally:
        try: os.unlink(defaults)
        except FileNotFoundError: pass


if __name__=='__main__':
    backup()
