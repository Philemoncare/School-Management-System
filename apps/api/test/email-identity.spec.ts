import { withSchoolIdentity } from '../src/communication/providers/email.provider';

/**
 * The central email account keeps its verified sending address; only the
 * display name changes per school. A school-supplied address is honoured only
 * when the platform verified it, and display names can never inject a new
 * header through a newline.
 */
describe('withSchoolIdentity', () => {
  const base = 'SchooMA <noreply@school.com>';

  it('shows the school name while keeping the platform address', () => {
    expect(
      withSchoolIdentity(base, { fromName: 'Greenwood Academy Administration' }),
    ).toBe('"Greenwood Academy Administration" <noreply@school.com>');
  });

  it('uses a verified school address when configured', () => {
    expect(
      withSchoolIdentity(base, {
        fromName: 'Greenwood Academy Administration',
        fromAddress: 'noreply@greenwood.edu.gh',
      }),
    ).toBe('"Greenwood Academy Administration" <noreply@greenwood.edu.gh>');
  });

  it('leaves the platform identity untouched when there is no school context', () => {
    expect(withSchoolIdentity(base, {})).toBe(base);
  });

  it('strips newlines and quotes so a display name cannot inject a header', () => {
    expect(
      withSchoolIdentity(base, { fromName: 'Green"\r\nBcc: evil@example.com' }),
    ).toBe('"GreenBcc: evil@example.com" <noreply@school.com>');
  });
});
