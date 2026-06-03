# chunk

> Split an array into consecutive sub-arrays of at most `size` elements.

## Should
- split [1,2,3,4,5] with size 2 into [[1,2],[3,4],[5]]
- include a final shorter chunk when the length is not a multiple of size
- throw a RangeError when size is zero or negative

## Should not
- not drop trailing elements that do not fill a complete chunk
