#!/usr/bin/env python3
"""把对话中识别出的待办加入正在运行的 DeskTodo。

用法:
  python3 inbox-push.py '{"text":"交周报","category":"work"}'
  python3 inbox-push.py '[{"text":"买牛奶","category":"life","due":"11/30"}]'

字段: text 必填, category 分类(work/life/sports/study/...), due 截止(M/D), remindAt 提醒时间(ISO8601)。
每次调用追加一行 JSON，应用会自动读取并清空。
"""
import json
import os
import sys
import fcntl

INBOX = os.path.expanduser('~/Library/Application Support/desk-todo/desk-todo-inbox.jsonl')

def main():
    if len(sys.argv) < 2:
        print('用法: inbox-push.py <json对象或数组>')
        sys.exit(1)
    try:
        data = json.loads(sys.argv[1])
    except json.JSONDecodeError as e:
        print('JSON 格式错误:', e)
        sys.exit(1)
    items = data if isinstance(data, list) else [data]
    clean = []
    for it in items:
        if not isinstance(it, dict) or not str(it.get('text', '')).strip():
            continue
        clean.append({
            'text': str(it['text']).strip(),
            'category': str(it.get('category') or 'life').strip() or 'life',
            'due': it.get('due') or None,
            'remindAt': it.get('remindAt') or None
        })
    os.makedirs(os.path.dirname(INBOX), exist_ok=True)
    with open(INBOX, 'a', encoding='utf-8') as f:
        fcntl.flock(f.fileno(), fcntl.LOCK_EX)
        for it in clean:
            f.write(json.dumps(it, ensure_ascii=False) + '\n')
        f.flush()
        fcntl.flock(f.fileno(), fcntl.LOCK_UN)
    print(f'已加入 {len(clean)} 条待办')

if __name__ == '__main__':
    main()
