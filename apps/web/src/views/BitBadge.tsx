// The bit index in front of a bitmask option, so a chip lines up with the
// number the bitmask calculator lists for the same parameter.
export function BitBadge({ bit }: { bit: number }) {
  return (
    <span className="scoped-bitmask-bit__num" aria-label={`bit ${bit}`} data-testid={`bit-badge-${bit}`}>
      {bit}
    </span>
  )
}
