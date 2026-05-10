import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'react';

export function Input({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  return (
    <label>
      {label && <span>{label}</span>}
      <input className="input" {...rest} />
    </label>
  );
}

export function Textarea({ label, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  return (
    <label>
      {label && <span>{label}</span>}
      <textarea className="textarea" {...rest} />
    </label>
  );
}
