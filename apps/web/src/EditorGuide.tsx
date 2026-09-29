import type { ReactNode } from 'react';

interface EditorGuideProps {
  readonly label: string;
  readonly children: ReactNode;
}

export function EditorGuide({ label, children }: EditorGuideProps) {
  return (
    <details className="editor-guide">
      <summary aria-label={label} title={label}>?</summary>
      <div className="editor-guide-content">{children}</div>
    </details>
  );
}
