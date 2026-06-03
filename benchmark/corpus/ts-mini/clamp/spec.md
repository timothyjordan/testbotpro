# clamp

> Constrain a number to the inclusive range [min, max].

## Should
- return the value unchanged when it is within [min, max]
- return min when the value is below min
- return max when the value is above max

## Should not
- never return a value greater than max
- never return a value less than min
