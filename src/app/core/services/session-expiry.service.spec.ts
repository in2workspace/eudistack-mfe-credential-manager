import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { AuthService } from './auth.service';
import {
  SESSION_EXPIRED_LOOP_WINDOW_MS,
  SESSION_EXPIRED_REDIRECT_KEY,
  SESSION_EXPIRED_REDIRECT_MS,
  SessionExpiryService,
} from './session-expiry.service';

describe('SessionExpiryService', () => {
  let service: SessionExpiryService;
  let login: jest.Mock;

  beforeEach(() => {
    sessionStorage.clear();
    login = jest.fn();
    TestBed.configureTestingModule({ providers: [{ provide: AuthService, useValue: { login } }] });
    service = TestBed.inject(SessionExpiryService);
  });

  afterEach(() => sessionStorage.clear());

  it('goes to sign in after the message has been on screen for a moment (AC-16)', fakeAsync(() => {
    service.expired();

    tick(SESSION_EXPIRED_REDIRECT_MS - 1);
    expect(login).not.toHaveBeenCalled();
    tick(1);
    expect(login).toHaveBeenCalledTimes(1);
  }));

  it('starts a single sign-in when the list and the panel both report the expiry', fakeAsync(() => {
    service.expired();
    tick(1000);
    service.expired();
    tick(SESSION_EXPIRED_REDIRECT_MS * 3);

    expect(login).toHaveBeenCalledTimes(1);
  }));

  it('records only the time of the sign-in', fakeAsync(() => {
    service.expired();
    tick(SESSION_EXPIRED_REDIRECT_MS);

    expect(Number(sessionStorage.getItem(SESSION_EXPIRED_REDIRECT_KEY))).toBeGreaterThan(0);
    expect(Object.keys(sessionStorage)).toEqual([SESSION_EXPIRED_REDIRECT_KEY]);
  }));

  it('does not redirect again when the expiry comes right after a sign-in, and offers the button instead', fakeAsync(() => {
    sessionStorage.setItem(SESSION_EXPIRED_REDIRECT_KEY, String(Date.now() - 5000));

    service.expired();
    tick(SESSION_EXPIRED_REDIRECT_MS * 3);

    expect(login).not.toHaveBeenCalled();
    expect(service.manualSignIn()).toBe(true);
  }));

  it('redirects again when the previous sign-in is older than the loop window', fakeAsync(() => {
    sessionStorage.setItem(SESSION_EXPIRED_REDIRECT_KEY, String(Date.now() - SESSION_EXPIRED_LOOP_WINDOW_MS - 1));

    service.expired();
    tick(SESSION_EXPIRED_REDIRECT_MS);

    expect(login).toHaveBeenCalledTimes(1);
    expect(service.manualSignIn()).toBe(false);
  }));

  it('signs in from the button and records it, so another 401 right after keeps the button', () => {
    service.signIn();

    expect(login).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(SESSION_EXPIRED_REDIRECT_KEY)).not.toBeNull();
  });
});
