#!/usr/bin/env python3
"""第1回の強さの調整のおわびメール（10000G・2週間・送った日までに始めた人だけ）。第1回の調整と同じ日に1回だけ流す（オーナー 11-29。第3弾の前に送る）。
   python3 tools/balance/owabi_mail.py --dry-run   … 中身を見るだけ
   python3 tools/balance/owabi_mail.py             … game-data.json の mail に足して version +1（もう入っていれば何もしない）
流す前に git fetch → rebase。流したあと sw.js の CACHE を上げて push し、オーナーに工房のリロードを頼む。"""
import json, sys, datetime
DRY = '--dry-run' in sys.argv
GD = 'game-data.json'
today = datetime.date.today(); until = today + datetime.timedelta(days=14)
md = f'{until.month}月{until.day}日'
mail = {
  'id': f'mm{today:%m%d}owabi', 'date': today.isoformat(), 'until': until.isoformat(),
  'title': 'カード・ルールの調整とお詫び',
  'body': ('いつも「境界の召喚士」を遊んでくれて、ありがとうございます。\n'
           '本日、ルールとカードの調整を行いました。\n\n'
           '━━━━━━━━━━━━━━\n'
           '■ ルールの追加：押し出し\n'
           '━━━━━━━━━━━━━━\n'
           '場がいっぱい（4体）のときでも、手札のキャラを出せるようになりました。\n'
           '・自分の場のキャラを1体選んで、墓地へ「押し出し」てから出します\n'
           '・押し出したキャラは「倒された」扱いになりません（倒されたときの効果は発動しません）\n'
           '・効果でキャラを出すカードは、押し出すか、押し出さないかを選べます\n'
           '・やめることもできます\n\n'
           '━━━━━━━━━━━━━━\n'
           '■ カードの調整（12枚）\n'
           '━━━━━━━━━━━━━━\n'
           '【白面九尾タマモ】登場時のダメージをなくしました\n'
           '【狐火】相手キャラにだけ1ダメージ（相手プレイヤーには当たらない）。相手の場にキャラがいなくても使える\n'
           '【化け狐】「化け葉」を手札に加えるのは、詠唱1（先にカードを1枚使っている）のときだけ。「狐火」はいつも加える\n'
           '【眠りの魔女】10/10 → 9/6\n'
           '【過充電】使える条件：自分のエナジーの最大値が3以上\n'
           '【召喚の角笛】使える条件：自分のエナジーの最大値が3以上\n'
           '【個人転送】コスト 1 → 3\n'
           '【非常電源】コスト 2 → 4\n'
           '【妖精の囁き】コストを下げる効果は、そのターンだけ（次のターンには残らない）\n'
           '【再起動プロトコル】手札を入れ替えて、同じ枚数を引く（1枚多く引く効果をなくしました）\n'
           '【自壊のコード】コスト 6 → 5\n'
           '【剣聖ヴァルトール】5/5 → 6/6\n'
           '※過充電などで一時的に増えたエナジーは、「エナジーの最大値」には入りません（画面では水色で表示されます）\n\n'
           '━━━━━━━━━━━━━━\n'
           '■ お詫び\n'
           '━━━━━━━━━━━━━━\n'
           '一部のカードが強くなりすぎていたのは、運営のミスです。デッキを組んでくれていたみなさん、申し訳ありませんでした。\n'
           'お詫びとして、10000G をお届けします。\n'
           '近日公開予定の第3弾「碧海と深淵の唄」のパックに向けて、ぜひ取っておいてください。\n\n'
           f'※このメールの受け取り期限は {md} までです。\n'
           '※届いていないときは、アプリを一度完全に閉じてから開き直してください。\n\n'
           'これからも「境界の召喚士」をよろしくお願いします！'),
  'to': 'before', 'gold': 10000, 'stones': 0, 'tickets': 0, 'senTickets': 0, 'cards': {}, 'picks': {}
}
d = json.loads(open(GD, encoding='utf-8').read())
if any(m.get('id') == mail['id'] for m in d.get('mail', [])): print('もう入っています'); sys.exit()
print(json.dumps(mail, ensure_ascii=False, indent=1))
if DRY: print('\n（--dry-run：ファイルは変えていません）'); sys.exit()
d.setdefault('mail', []).append(mail); d['version'] += 1; d['updated'] = today.isoformat()
open(GD, 'w', encoding='utf-8').write(json.dumps(d, ensure_ascii=False, indent=1) + '\n')
print(f'\nmail に足しました（version {d["version"]}）。sw.js の CACHE も上げること')
