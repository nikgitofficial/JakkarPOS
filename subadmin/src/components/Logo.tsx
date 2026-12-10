/** JMC POS logo. `full` is the stacked lockup (mark + wordmark); the default is the mark alone, for small spaces. */
export function Logo({ size = 36, full = false, className = '' }: { size?: number; full?: boolean; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={full ? '/logo-full.png' : '/logo-mark.png'} alt="JMC POS" width={size} height={size} className={`shrink-0 object-contain ${className}`} style={{ width: size, height: size }} />
  );
}
