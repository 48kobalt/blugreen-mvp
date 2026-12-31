import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { TermsText } from './TermsPage';

it('says plainly that improvement, experience and enjoyment are not guaranteed (LGL-01)', () => {
  const html = renderToStaticMarkup(<TermsText />);
  expect(html).toContain('<h2 id="no-guarantee">No guarantee of results</h2>');
  expect(html).toMatch(/does not guarantee any improvement in your golf game/);
  expect(html).toMatch(/satisfied with your experience/);
  expect(html).toMatch(/enjoy golf/);
  expect(html).toMatch(/Draft wording for review by BluGreen/);
});
