# コード

```ts
interface User {
  name: string
  age?: number
}

/** 挨拶を返す。 */
export function greet({ name }: User): string {
  return `こんにちは、${name}さん` // テンプレート文字列
}
```

```csharp
[Fact]
public async Task Returns_the_document()
{
    await using var session = await TestSession.StartAsync();
    Assert.Equal(200, (int)response.StatusCode);
}
```

```python
def fib(n: int) -> int:
    """フィボナッチ数を返す。"""
    return n if n < 2 else fib(n - 1) + fib(n - 2)
```

```sh
curl -fsSL https://example.com/install.sh | sh # 導入
```

```json
{ "name": "tmv", "version": 1, "private": true, "tags": ["markdown", null] }
```

```html
<!doctype html>
<p class="note">本文</p>
```

```css
.note { color: #0969da; margin: 0 auto; }
```

```diff
- 古い行
+ 新しい行
```

## ファイル名の付いたコード

```ts:src/main.ts
const answer = 42
```

## 未対応の言語

```brainfuck
++++++++[>++++++++<-]>+. <b>そのまま</b>
```

## 言語なし

```
  字下げと <タグ> を保つ
```

    字下げによるコードブロック

## 長い行

```js
const veryLongLine = ['折り返さずに', '横にスクロールします', '折り返さずに', '横にスクロールします', '折り返さずに', '横にスクロールします']
```
