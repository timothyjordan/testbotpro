# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: generated.spec.ts >> wrong note count
- Location: .tmp-testbotpro/515af9ac-500e-44e4-8354-2b27192bda7a/generated.spec.ts:3:1

# Error details

```
Error: expect(locator).toHaveCount(expected) failed

Locator:  getByTestId('note')
Expected: 99
Received: 2
Timeout:  5000ms

Call log:
  - Expect "toHaveCount" with timeout 5000ms
  - waiting for getByTestId('note')
    14 × locator resolved to 2 elements
       - unexpected value "2"

```

# Page snapshot

```yaml
- generic [active] [ref=e1]:
  - heading "Your notes" [level=1] [ref=e2]
  - paragraph [ref=e3]: Signed in as alice
  - list [ref=e4]:
    - listitem [ref=e5]: alice note 1
    - listitem [ref=e6]: alice note 2
```

# Test source

```ts
  1 | 
  2 | import { test, expect } from '@playwright/test';
  3 | test('wrong note count', async ({ page }) => {
  4 |   await page.goto('/');
  5 |   await page.getByLabel('handle').fill('alice');
  6 |   await page.getByRole('button', { name: 'Sign in' }).click();
> 7 |   await expect(page.getByTestId('note')).toHaveCount(99);
    |                                          ^ Error: expect(locator).toHaveCount(expected) failed
  8 | });
  9 | 
```