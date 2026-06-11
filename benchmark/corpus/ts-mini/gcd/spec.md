# gcd

> The greatest common divisor of two non-negative integers (gcd(n, 0) = n, gcd(0, 0) = 0).

## Should
- return 4 for gcd(12, 8)
- return `a` when `b` is 0, so gcd(7, 0) is 7
- return `b` when `a` is 0, so gcd(0, 5) is 5
- return 1 for two coprime numbers such as gcd(9, 28)

## Should not
- never return 0 for two inputs that share a divisor greater than 0
- not return a value that fails to divide both inputs evenly
