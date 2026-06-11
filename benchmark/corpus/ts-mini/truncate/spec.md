# truncate

> Shorten a string to at most `max` characters, marking a cut with a trailing "..." (max is at least 3).

## Should
- return the input unchanged when it is at most `max` characters long
- when the input is longer than `max`, end the result with "..."
- turn "hello world" with max 8 into "hello..."

## Should not
- never return a string longer than `max` characters
