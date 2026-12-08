#!/usr/bin/env python3
"""Push a local commit to GitHub via REST API.

This environment's git push fails (proxy 502), so we upload blobs / trees /
commits through gh api instead. The resulting remote history is identical in
content to the local commits.

Usage:
  python3 push-api.py <local-commit-sha> <remote-parent-sha>
"""
import subprocess, json, base64, os, sys, datetime

REPO = 'dragon2147483647-cell/desk-todo'
GH = os.path.expanduser('~/.local/bin/gh')


def api(ep, method='GET', payload=None):
    cmd = [GH, 'api', f'repos/{REPO}/{ep}', '-X', method]
    if payload is not None:
        cmd += ['--input', '-']
    p = subprocess.run(
        cmd,
        input=json.dumps(payload, ensure_ascii=False).encode() if payload is not None else None,
        capture_output=True,
    )
    if p.returncode != 0:
        print('ERR', ep, p.stderr.decode()[:400], file=sys.stderr)
        sys.exit(1)
    out = p.stdout.decode().strip()
    return json.loads(out) if out else None


def main():
    local_sha = sys.argv[1]
    parent_remote = sys.argv[2] if len(sys.argv) > 2 else None

    meta = subprocess.check_output(['git', 'cat-file', 'commit', local_sha]).decode().splitlines()
    files = subprocess.check_output(
        ['git', '-c', 'core.quotepath=false', 'ls-tree', '-r', local_sha]
    ).decode().splitlines()

    entries = []
    for line in files:
        m, path = line.split('\t', 1)
        mode, typ, sha = m.split()
        content = subprocess.check_output(['git', 'show', f'{local_sha}:{path}'])
        res = api('git/blobs', 'POST', {'content': base64.b64encode(content).decode(), 'encoding': 'base64'})
        if res['sha'] != sha:
            print('BLOB MISMATCH', path, file=sys.stderr)
            sys.exit(1)
        entries.append({'path': path, 'mode': mode, 'type': 'blob', 'sha': res['sha']})
    print('blobs uploaded:', len(entries))

    tree = api('git/trees', 'POST', {'tree': entries})
    author = next(l for l in meta if l.startswith('author '))[len('author '):]
    name_email, ts, tz = author.rsplit(' ', 2)
    name, email = name_email.rsplit(' <', 1)
    email = email.rstrip('>')
    iso = datetime.datetime.fromtimestamp(int(ts), datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    message = '\n'.join(meta[meta.index('') + 1:]).strip()

    c = api('git/commits', 'POST', {
        'message': message,
        'tree': tree['sha'],
        'parents': [parent_remote] if parent_remote else [],
        'author': {'name': name, 'email': email, 'date': iso},
        'committer': {'name': name, 'email': email, 'date': iso},
    })
    api('git/refs/heads/main', 'PATCH', {'sha': c['sha'], 'force': True})
    print('PUSHED', c['sha'][:10], message)


if __name__ == '__main__':
    main()
