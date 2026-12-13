import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, of } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { ChatService } from '../../core/services/chat.service';
import { GiphyService } from '../../core/services/giphy.service';
import { UserService } from '../../core/services/user.service';
import { ChatComponent } from './chat.component';

describe('Chat presentation', () => {
  it('keeps the composer, GIF picker and members panel usable', async () => {
    const sent: string[] = [];
    await TestBed.configureTestingModule({
      imports: [ChatComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { currentUser$: NEVER } },
        { provide: UserService, useValue: {
          users$: of([]), watchUsers: () => {}, stopWatchingUsers: () => {}, stopHeartbeat: () => {},
        } },
        { provide: ChatService, useValue: {
          messages$: of([]), loadError$: of(''), unsubscribe: () => {},
          sendMessage: async (message: string) => { sent.push(message); },
        } },
        { provide: GiphyService, useValue: { trending: async () => [] } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ChatComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toBe('Salon cinéma');
    const members = page.querySelector<HTMLButtonElement>('.members-btn')!;
    members.click();
    fixture.detectChanges();
    expect(members.getAttribute('aria-expanded')).toBe('true');
    page.querySelector<HTMLButtonElement>('.close-drawer')!.click();
    fixture.detectChanges();
    expect(members.getAttribute('aria-expanded')).toBe('false');
    page.querySelector<HTMLButtonElement>('.gif-btn')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(page.querySelector('app-gif-picker')).not.toBeNull();
    fixture.componentInstance.newMessage = 'Un film à recommander';
    page.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(sent).toEqual(['Un film à recommander']);
    expect(page.querySelector('app-gif-picker')).toBeNull();
  });
});
