'use client';

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

interface TokenAvatarProps {
  symbol: string;
  imageUrl?: string;
  size?: 'sm' | 'md';
  className?: string;
}

export function TokenAvatar({
  symbol,
  imageUrl,
  size = 'md',
  className,
}: TokenAvatarProps) {
  const cleanSym = symbol.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 3) || '?';
  const dim = size === 'sm' ? 'size-5 text-[9px]' : 'size-6 text-[10px]';

  return (
    <Avatar
      className={cn(
        'shrink-0 border border-border bg-secondary',
        dim,
        className
      )}
    >
      {imageUrl ? (
        <AvatarImage
          src={imageUrl}
          alt={`${symbol} token icon`}
          width={size === 'sm' ? 20 : 24}
          height={size === 'sm' ? 20 : 24}
          className="object-cover"
        />
      ) : null}
      <AvatarFallback
        translate="no"
        className="bg-secondary font-mono font-medium text-muted-foreground"
      >
        {cleanSym}
      </AvatarFallback>
    </Avatar>
  );
}

interface PairAvatarProps {
  baseSymbol: string;
  quoteSymbol: string;
  baseImageUrl?: string;
  quoteImageUrl?: string;
}

export function PairAvatar({
  baseSymbol,
  quoteSymbol,
  baseImageUrl,
  quoteImageUrl,
}: PairAvatarProps) {
  return (
    <div className="relative flex shrink-0 items-center pr-2">
      <TokenAvatar symbol={baseSymbol} imageUrl={baseImageUrl} size="md" />
      <TokenAvatar
        symbol={quoteSymbol}
        imageUrl={quoteImageUrl}
        size="sm"
        className="-ml-2 ring-2 ring-background"
      />
    </div>
  );
}
