import * as React from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils/helpers';
import { Button } from './button';

/**
 * A command or a config snippet with a header and a copy button. Follows the
 * shadcn code-block composition; plain text only, no syntax highlighting.
 */
const CodeBlock = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn('border-border bg-muted/40 overflow-hidden rounded-lg border', className)}
      {...props}
    />
  )
);
CodeBlock.displayName = 'CodeBlock';

const CodeBlockHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'border-border flex h-9 items-center justify-between gap-3 border-b pr-1 pl-3',
        className
      )}
      {...props}
    />
  )
);
CodeBlockHeader.displayName = 'CodeBlockHeader';

const CodeBlockTitle = React.forwardRef<HTMLSpanElement, React.HTMLAttributes<HTMLSpanElement>>(
  ({ className, ...props }, ref) => (
    <span
      ref={ref}
      className={cn('text-muted-foreground min-w-0 truncate text-xs', className)}
      {...props}
    />
  )
);
CodeBlockTitle.displayName = 'CodeBlockTitle';

const CodeBlockActions = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('flex shrink-0 items-center gap-1', className)} {...props} />
  )
);
CodeBlockActions.displayName = 'CodeBlockActions';

interface CodeBlockCopyButtonProps extends Omit<
  React.ComponentPropsWithoutRef<typeof Button>,
  'value' | 'onClick' | 'onCopy'
> {
  /** The text to copy. */
  value: string;
  /** Accessible name, already translated. */
  label: string;
  /** Writes to the clipboard; the caller supplies it so the primitive stays free of app APIs. */
  onCopy: (value: string) => void | Promise<void>;
}

const COPIED_MS = 1500;

const CodeBlockCopyButton = React.forwardRef<HTMLButtonElement, CodeBlockCopyButtonProps>(
  ({ value, label, onCopy, className, ...props }, ref) => {
    const [copied, setCopied] = React.useState(false);
    React.useEffect(() => {
      if (!copied) return;
      const timer = setTimeout(() => setCopied(false), COPIED_MS);
      return () => clearTimeout(timer);
    }, [copied]);
    return (
      <Button
        ref={ref}
        variant="ghost"
        size="icon-sm"
        aria-label={label}
        tooltip={label}
        className={cn('text-muted-foreground', className)}
        onClick={async () => {
          await onCopy(value);
          setCopied(true);
        }}
        {...props}
      >
        {copied ? <Check className="text-primary h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      </Button>
    );
  }
);
CodeBlockCopyButton.displayName = 'CodeBlockCopyButton';

interface CodeBlockContentProps extends React.HTMLAttributes<HTMLPreElement> {
  /** Wrap long lines instead of scrolling sideways. */
  wrap?: boolean;
}

const CodeBlockContent = React.forwardRef<HTMLPreElement, CodeBlockContentProps>(
  ({ className, wrap = false, children, ...props }, ref) => (
    <pre
      ref={ref}
      dir="ltr"
      tabIndex={0}
      className={cn(
        'text-foreground overflow-x-auto p-3 font-mono text-xs leading-relaxed outline-none',
        wrap ? 'break-words whitespace-pre-wrap' : 'whitespace-pre',
        className
      )}
      {...props}
    >
      <code>{children}</code>
    </pre>
  )
);
CodeBlockContent.displayName = 'CodeBlockContent';

export {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
};
