import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { App } from './app';
import { AuthComponent } from './features/auth/auth.component';
import { AuthService } from './core/services/auth.service';
import { UserService } from './core/services/user.service';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([{ path: 'auth', component: AuthComponent }]),
        { provide: AuthService, useValue: { init: () => {}, currentUser$: of(null) } },
        { provide: UserService, useValue: { profile$: of(null), users$: of([]), stopWatchingProfile: () => {} } },
      ],
    }).compileComponents();
  });

  it('should create the app', () => {
    expect(TestBed.createComponent(App).componentInstance).toBeTruthy();
  });

  it('renders the visible and accessible Talk Box brand', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    const brand = (fixture.nativeElement as HTMLElement).querySelector('.brand');
    expect(brand?.textContent?.trim().replace(/\s+/g, ' ')).toBe('Talk Box');
    expect(brand?.getAttribute('aria-label')).toContain('TalkBox');
  });
});
