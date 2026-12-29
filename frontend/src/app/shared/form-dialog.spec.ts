import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { FormDialog, FormSpec } from './form-dialog';

describe('FormDialog', () => {
  let fixture: ComponentFixture<FormDialog>;
  const el = () => fixture.nativeElement as HTMLElement;
  const input = (key: string) => el().querySelector<HTMLInputElement>(`#f-${key}`);

  beforeAll(() => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
  });

  function render(submit: FormSpec['submit']): void {
    fixture = TestBed.createComponent(FormDialog);
    fixture.componentRef.setInput('spec', {
      heading: 'Add rule',
      action: 'Add rule',
      done: 'Added',
      submit,
      fields: [
        {
          key: 'kind',
          label: 'Kind',
          type: 'select',
          required: true,
          value: 'min',
          options: [
            { value: 'min', label: 'Min' },
            { value: 'silent', label: 'Silent' },
          ],
        },
        {
          key: 'threshold',
          label: 'Threshold',
          type: 'number',
          required: true,
          min: 0,
          showIf: (v) => v['kind'] === 'min',
        },
      ],
    } satisfies FormSpec);
    fixture.detectChanges();
  }
  const submit = () => {
    el().querySelector('form')!.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
  };
  const type = (key: string, value: string) => {
    input(key)!.value = value;
    input(key)!.dispatchEvent(new Event('input'));
  };

  it('does not submit an incomplete form, and says what is missing', () => {
    let calls = 0;
    render(() => of(calls++));
    submit();
    expect(calls).toBe(0);
    expect(input('threshold')!.getAttribute('aria-invalid')).toBe('true');
    expect(el().textContent).toContain('Fill in this field');
  });

  it('leaves hidden fields out of the submitted value', () => {
    let sent: unknown;
    render((v) => of((sent = v)));
    const select = el().querySelector<HTMLSelectElement>('#f-kind')!;
    select.selectedIndex = [...select.options].findIndex((o) => o.text.trim() === 'Silent');
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(input('threshold')).toBeNull();
    submit();
    expect(sent).toEqual({ kind: 'silent' });
  });

  it('shows a server-side error next to its field', () => {
    const error = {
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Invalid fields',
        details: [{ field: 'threshold', message: 'threshold is too high' }],
      },
    };
    render(() => throwError(() => new HttpErrorResponse({ status: 400, error })));
    type('threshold', '12');
    submit();
    expect(el().querySelector('#d-threshold')!.textContent).toContain('threshold is too high');
  });
});
