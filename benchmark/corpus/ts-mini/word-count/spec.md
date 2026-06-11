# wordCount

> Count the whitespace-separated words in a string.

## Should
- count "hello world" as 2 words
- collapse runs of whitespace, so "a   b" counts as 2 words
- ignore leading and trailing whitespace

## Should not
- not count an empty string as a word (return 0)
- not count a whitespace-only string as a word (return 0)
