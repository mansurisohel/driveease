import logoMark from '../assets/images/logo/logo-mark.png';

// DriveEase brand lockup: your logo mark + the Exo 2 wordmark (wordmark styling unchanged)
export default function Logo({ size = 'md', variant = 'dark' }) {
  const sizes = { sm: 'text-xl', md: 'text-3xl', lg: 'text-4xl' };
  const marks = { sm: 'h-7 w-7', md: 'h-10 w-10', lg: 'h-12 w-12' };
  const sz = sizes[size] || sizes.md;
  const textColor   = variant === 'light' ? 'text-white'      : 'text-gray-900';
  const accentColor = variant === 'light' ? 'text-accent-400' : 'text-primary-600';

  return (
    <span className="inline-flex items-center gap-2 select-none">
      <img src={logoMark} alt="DriveEase logo" className={`${marks[size] || marks.md} object-contain shrink-0`} draggable="false" />
      <span
        className={`font-logo font-extrabold leading-none tracking-tight ${sz} ${textColor}`}
        style={{ fontFamily: '"Exo 2", sans-serif', letterSpacing: '-0.02em' }}
      >
        Drive<span className={accentColor} style={{ fontStyle: 'italic' }}>Ease</span>
      </span>
    </span>
  );
}
