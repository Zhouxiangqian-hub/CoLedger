import sys
from urllib.parse import urlparse

from sqlalchemy import text

from .config import ALLOWED_HOSTS, APP_ENV, APP_HOST, DATABASE_URL, JWT_SECRET
from .database import engine


def main():
    errors=[]
    if APP_ENV=='production':
        if JWT_SECRET=='coledger-local-dev-secret-change-me-in-production' or len(JWT_SECRET)<32:
            errors.append('JWT_SECRET must be a unique random value of at least 32 characters')
        if DATABASE_URL.startswith('mysql'):
            parsed=urlparse(DATABASE_URL.replace('mysql+pymysql://','https://',1))
            if parsed.username in {'root','coledger'}:
                errors.append('Use a dedicated, non-root MySQL application user')
            if parsed.password in {'','coledger_local'} or len(parsed.password or '')<24:
                errors.append('Use a unique MySQL password of at least 24 characters')
            try:
                with engine.connect() as conn:
                    values=dict(conn.execute(text("SHOW GLOBAL VARIABLES WHERE Variable_name IN ('bind_address','mysqlx_bind_address')")).all())
                for name,address in values.items():
                    if address not in {'127.0.0.1','::1','localhost'}:
                        errors.append(f'MySQL {name}={address}; bind only to loopback')
            except Exception as exc:
                errors.append(f'Unable to verify MySQL network bind: {exc}')
        if APP_HOST not in {'127.0.0.1','::1','localhost'}:
            errors.append('APP_HOST must remain loopback; expose only the TLS tunnel/proxy port')
        if '*' in ALLOWED_HOSTS:
            errors.append('ALLOWED_HOSTS must list exact public hostnames, not *')
        if set(ALLOWED_HOSTS).issubset({'localhost','127.0.0.1','::1','testserver'}):
            errors.append('ALLOWED_HOSTS must include the HTTPS hostname used by family clients')
    try:
        with engine.connect() as conn: conn.execute(text('SELECT 1'))
    except Exception as exc:
        errors.append(f'Database connection failed: {exc}')
    if errors:
        print('Deployment checks failed:')
        for e in errors: print(f'- {e}')
        return 1
    print(f'Deployment checks passed ({APP_ENV}; {engine.url.get_backend_name()})')
    return 0


if __name__=='__main__':
    sys.exit(main())
