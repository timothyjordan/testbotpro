# mod

> Euclidean modulo: for a positive divisor `n`, the result is the non-negative remainder in [0, n).

## Should
- return 1 for mod(7, 3)
- return 2 for mod(-1, 3)
- return 0 for mod(6, 3)

## Should not
- never return a negative value for a positive divisor
- never return a value greater than or equal to `n`
