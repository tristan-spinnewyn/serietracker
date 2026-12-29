// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import React from 'react';

const { fontCalls } = vi.hoisted(() => ({
  fontCalls: {
    inter: [] as unknown[],
    jetbrainsMono: [] as unknown[],
  },
}));

vi.mock('next/font/google', () => ({
  Inter: (opts: unknown) => {
    fontCalls.inter.push(opts);
    return { variable: 'inter-font-var' };
  },
  JetBrains_Mono: (opts: unknown) => {
    fontCalls.jetbrainsMono.push(opts);
    return { variable: 'jetbrains-mono-font-var' };
  },
}));

vi.mock('@/app/globals.css', () => ({}));

import RootLayout from '@/app/layout';

describe('RootLayout', () => {
  it('loads self-hosted Inter and JetBrains_Mono fonts with CSS variables', () => {
    expect(fontCalls.inter).toEqual([
      expect.objectContaining({
        subsets: ['latin'],
        variable: '--font-inter',
        display: 'swap',
      }),
    ]);
    expect(fontCalls.jetbrainsMono).toEqual([
      expect.objectContaining({
        subsets: ['latin'],
        variable: '--font-jetbrains-mono',
        display: 'swap',
      }),
    ]);
  });

  it('applies both font variable classes on the html element', () => {
    const element = RootLayout({ children: <div>content</div> });
    expect(element.type).toBe('html');
    expect(element.props.lang).toBe('fr');
    expect(element.props.className).toContain('inter-font-var');
    expect(element.props.className).toContain('jetbrains-mono-font-var');
  });
});
