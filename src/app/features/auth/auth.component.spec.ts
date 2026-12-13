import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { AuthComponent } from './auth.component';

describe('Auth presentation', () => {
  it('switches modes while preserving the original form fields', async () => {
    await TestBed.configureTestingModule({
      imports: [AuthComponent],
      providers: [provideRouter([]), { provide: AuthService, useValue: {} }],
    }).compileComponents();
    const fixture = TestBed.createComponent(AuthComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('input[name=pseudo]')).not.toBeNull();
    const login = page.querySelectorAll<HTMLButtonElement>('.tabs button')[1];
    login.click();
    fixture.detectChanges();
    expect(login.getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('input[name=pseudo]')).toBeNull();
    expect(page.querySelector('input[name=password]')?.getAttribute('autocomplete')).toBe('current-password');
    expect(page.querySelector('button[type=submit]')?.textContent?.trim()).toBe('Se connecter');
  });
});
