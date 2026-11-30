import { HttpRequest, HttpErrorResponse, HttpResponse, HttpStatusCode, HttpEvent } from "@angular/common/http";
import { TestBed, fakeAsync, tick } from "@angular/core/testing";
import { TranslateService } from "@ngx-translate/core";
import { throwError, of } from "rxjs";
import { DialogWrapperService } from "src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service";
import { ServeErrorInterceptor } from "./server-error-interceptor";
import { DialogComponent } from "src/app/shared/components/dialog/dialog-component/dialog.component";
import { TenantService } from "../services/tenant.service";
import { signal } from "@angular/core";
import { API_PATH } from '../constants/api-paths.constants';

const TEST_IAM_URL = 'https://verifier.test.example.org';

describe('ServeErrorInterceptor', () => {
  let interceptor: ServeErrorInterceptor;
  let dialogServiceSpy: { openErrorInfoDialog: jest.Mock };
  let translateServiceSpy: { instant: jest.Mock };
  let tenantServiceMock: { iamUrl: () => string };
  let httpRequest: Partial<HttpRequest<any>>;
  let httpHandler: { handle: jest.Mock };

  beforeEach(() => {
    httpRequest = { url: 'mocked-url', method: 'GET' } as Partial<HttpRequest<any>>;
    httpHandler = { handle: jest.fn() };
    dialogServiceSpy = { openErrorInfoDialog: jest.fn().mockReturnValue('') };
    translateServiceSpy = { instant: jest.fn() };
    tenantServiceMock = { iamUrl: signal(TEST_IAM_URL) };

    TestBed.configureTestingModule({
      providers: [
        { provide: DialogWrapperService, useValue: dialogServiceSpy },
        { provide: TenantService, useValue: tenantServiceMock },
        ServeErrorInterceptor,
        { provide: TranslateService, useValue: translateServiceSpy }
      ]
    });

    interceptor = TestBed.inject(ServeErrorInterceptor);

  });

  afterEach(() => {
    TestBed.resetTestingModule();
    jest.clearAllMocks();
  });

  it('should be created', () => {
    expect(interceptor).toBeTruthy();
  });

  // The audit section (EUD-293) renders its own message for every error of the audit API, rate limiting
  // included, so a dialog on top would hide it.
  describe('when the audit API answers an error', () => {
    it.each([400, 401, 403, 409, 429, 500])('opens no dialog for status %s and rethrows the error', (status: number, done: jest.DoneCallback) => {
      const request = { url: 'https://sandbox.dev.eudistack.net/audit/api/v1/events', method: 'GET' } as HttpRequest<unknown>;
      const error = new HttpErrorResponse({ status });
      httpHandler.handle.mockReturnValue(throwError(() => error));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      interceptor.intercept(request, httpHandler).subscribe({
        next: () => done(new Error('expected an error, not a response')),
        error: (err: HttpErrorResponse) => {
          expect(err).toBe(error);
          expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
          done();
        }
      });
    });

    it('logs only the status and the type of the error, not the request or the body', done => {
      const request = { url: 'https://sandbox.dev.eudistack.net/audit/api/v1/events?cursor=signed-secret', method: 'GET' } as HttpRequest<unknown>;
      const error = new HttpErrorResponse({
        status: 403,
        url: request.url,
        error: { type: 'forbidden', detail: 'tenant sandbox, organization VATES-B00000000, actor jane@example.com' },
      });
      httpHandler.handle.mockReturnValue(throwError(() => error));
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

      interceptor.intercept(request, httpHandler).subscribe({
        error: () => {
          const logged = JSON.stringify(consoleError.mock.calls);
          expect(logged).toContain('403');
          expect(logged).toContain('forbidden');
          expect(logged).not.toContain('signed-secret');
          expect(logged).not.toContain('VATES-B00000000');
          expect(logged).not.toContain('jane@example.com');
          done();
        }
      });
    });

    it('also recognises the audit API by a relative URL', done => {
      const request = { url: '/audit/api/v1/events', method: 'GET' } as HttpRequest<unknown>;
      httpHandler.handle.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      interceptor.intercept(request, httpHandler).subscribe({
        error: () => {
          expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
          done();
        }
      });
    });

    it('still opens the dialog for an API outside /audit that merely contains the word', done => {
      const request = { url: 'https://sandbox.dev.eudistack.net/issuer/api/v1/audit-log', method: 'GET' } as HttpRequest<unknown>;
      httpHandler.handle.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      translateServiceSpy.instant.mockReturnValue('error.internal_server');

      interceptor.intercept(request, httpHandler).subscribe({
        error: () => {
          expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalled();
          done();
        }
      });
    });
  });

  describe('when HttpErrorResponse is received', () => {
    it('should call showAlert with the proper message for 404 error', fakeAsync(() => {
      const httpErrorResponse = new HttpErrorResponse({ status: 404, statusText: 'Not Found' });

      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.not_found');

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => {
          expect(err.status).toBe(404);
          expect(translateServiceSpy.instant).toHaveBeenCalledWith('error.not_found');
          expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.not_found');
        }
      });
      tick();
    }));

    it('should call showAlert with the proper message for 401 error', done => {
      const httpErrorResponse = new HttpErrorResponse({ status: 401, statusText: 'Unauthorized' });

      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.unauthorized');

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => {
          expect(err.status).toBe(401);
          expect(translateServiceSpy.instant).toHaveBeenCalledWith('error.unauthorized');
          expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.unauthorized');
          done();
        }
      });
    });

    it('should call showAlert with the proper message for 403 error', done => {
      const httpErrorResponse = new HttpErrorResponse({ status: 403, statusText: 'Forbidden' });

      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.forbidden');

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => {
          expect(err.status).toBe(403);
          expect(translateServiceSpy.instant).toHaveBeenCalledWith('error.forbidden');
          expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.forbidden');
          done();
        }
      });
    });

    it('should call showAlert with the proper message for 500 error', done => {
      const httpErrorResponse = new HttpErrorResponse({ status: 500, statusText: 'Internal Server Error' });

      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.internal_server');

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => {
          expect(err.status).toBe(500);
          expect(translateServiceSpy.instant).toHaveBeenCalledWith('error.internal_server');
          expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.internal_server');
          done();
        }
      });
    });

    it('should call showAlert with the proper message for unknown error', done => {
      const httpErrorResponse = new HttpErrorResponse({ status: 0, statusText: 'Unknown Error' });

      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.unknown_error');

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => {
          expect(err.status).toBe(0);
          expect(translateServiceSpy.instant).toHaveBeenCalledWith('error.unknown_error');
          expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.unknown_error');
          done();
        }
      });
    });

it('should handle errors silently for IAM endpoint and rethrow error', done => {
  const iamUrl = TEST_IAM_URL;
  const httpErrorResponse = new HttpErrorResponse({
    status: 401,
    statusText: 'Unauthorized',
    url: iamUrl
  });

  const customRequest = { ...httpRequest, url: iamUrl } as HttpRequest<any>;

  httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

  const logSpy = jest.spyOn(interceptor as any, 'logHandledSilentlyError');

  interceptor.intercept(customRequest, httpHandler).subscribe({
    next: () => fail('expected an error, not a response'),
    error: (err: HttpErrorResponse) => {
      expect(err).toBe(httpErrorResponse);
      expect(logSpy).toHaveBeenCalledWith(httpErrorResponse);
      done();
    }
  });
});


  });

  describe('when an empty body is received', () => {
    it('should handle an empty body response gracefully', done => {
      const httpResponse = new HttpResponse<unknown>({ body: null, status: HttpStatusCode.Ok });

      httpHandler.handle.mockReturnValue(of(httpResponse));
      translateServiceSpy.instant.mockReturnValue('Empty Body');

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: (result: HttpEvent<unknown>) => {
          if (result instanceof HttpResponse) {
            expect(result.body).toBeNull();
            done();
          }
        },
        error: () => fail('expected a response, not an error')
      });
    });
  });

  describe('when a correct response is received', () => {
    it('should pass the response through', done => {
      const expectedBody = { message: 'Correct Body' };
      const httpResponse = new HttpResponse({ body: expectedBody, status: HttpStatusCode.Ok });

      httpHandler.handle.mockReturnValue(of(httpResponse));

      interceptor.intercept(httpRequest as HttpRequest<any>, httpHandler).subscribe({
        next: (result: HttpEvent<unknown>) => {
          if (result instanceof HttpResponse) {
            expect(result.body).toEqual(expectedBody);
            done();
          }
        },
        error: () => fail('expected a response, not an error')
      });
    });
  });

  it('should handle error silently', () => {
    const mockError = { message: 'Error!' } as any;
    const logSpy = jest.spyOn(console, 'error');

    interceptor['logHandledSilentlyError'](mockError);
    expect(logSpy).toHaveBeenCalledTimes(2);

  });

  // Every static asset is fetched by code that owns a fallback for its absence (theme,
  // translations, custom-domain map, issuance UI policy). A dialog on top of that would
  // interrupt a user who did nothing and can do nothing, on every page load.
  describe('static assets', () => {
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([
      ['the shared tenant prefix', '/assets/tenants/issuance-ui.json'],
      ['the custom-domain map', '/assets/tenants/custom-domain.json'],
      ['a path relative to the base href', 'assets/theme.json'],
      ['a translation bundle', '/issuer/assets/i18n/es.json'],
      ['a fully qualified asset URL', 'https://kpmg.eudistack.net/assets/tenants/issuance-ui.json'],
    ])('should rethrow without a dialog for %s', (_label, url) => {
      const httpErrorResponse = new HttpErrorResponse({ status: 404, statusText: 'Not Found', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ ...httpRequest, url } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(404);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    // The segment boundaries matter: an API path that merely contains the word is not an asset.
    it.each([
      ['/api/v1/organizations', 'an API path'],
      ['/admin/v1/credential-assets', 'a path ending in the word'],
    ])('should still show the dialog for %s (%s)', url => {
      const httpErrorResponse = new HttpErrorResponse({ status: 404, statusText: 'Not Found', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.not_found');

      interceptor.intercept({ ...httpRequest, url } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: () => undefined,
      });

      expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.not_found');
    });
  });

  // The credential catalog screen (EUD-72) owns its own error states, retry action
  // included, for every failure shape — so a blocking dialog on top of it must never fire.
  describe('credential catalog endpoint', () => {
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([
      ['a path relative to the base href', `issuer${API_PATH.CREDENTIAL_CATALOG}`],
      ['an absolute path', API_PATH.CREDENTIAL_CATALOG],
      ['a fully qualified URL', `https://kpmg.eudistack.net/issuer${API_PATH.CREDENTIAL_CATALOG}`],
    ])('should rethrow without a dialog for %s (any status, e.g. an unexpected 200-with-HTML)', (_label, url) => {
      const httpErrorResponse = new HttpErrorResponse({ status: 200, statusText: 'OK', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ ...httpRequest, url } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(200);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    // Segment boundary: a path that merely ends with a similar suffix must not match.
    it('should still show the dialog for an unrelated path', () => {
      const url = '/issuer/api/v1/not-credential-catalog';
      const httpErrorResponse = new HttpErrorResponse({ status: 404, statusText: 'Not Found', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.not_found');

      interceptor.intercept({ ...httpRequest, url } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: () => undefined,
      });

      expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.not_found');
    });
  });

  // EUD-376: the attestation section reads the attestation catalogue only for its search identifiers and
  // degrades without them (design EUD-303 AD-7), so a failed read never opens a dialog.
  describe('attestation catalogue read', () => {
    const url = `https://sandbox.dev.eudistack.net/issuer${API_PATH.ATTESTATION_CATALOG}`;

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([
      ['a fully qualified URL', url],
      ['a relative URL', `issuer${API_PATH.ATTESTATION_CATALOG}`],
    ])('rethrows a failed GET without a dialog for %s', (_label, requestUrl) => {
      const httpErrorResponse = new HttpErrorResponse({ status: 500, statusText: 'Server Error', url: requestUrl });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ url: requestUrl, method: 'GET' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(500);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    it('logs only the status and the problem type of a failed read, never the answer (SEC-23)', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const httpErrorResponse = new HttpErrorResponse({
        status: 500, statusText: 'Server Error', url, error: { type: 'internal_error', detail: 'catalogue of tenant sandbox unreadable' },
      });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      interceptor.intercept({ url, method: 'GET' } as HttpRequest<any>, httpHandler).subscribe({ error: () => undefined });

      expect(consoleError).toHaveBeenCalledWith('Handled silently (query API):', 500, 'internal_error');
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain('unreadable');
    });

    it('still shows the dialog for a failed write to the catalogue, which this section never makes', () => {
      const httpErrorResponse = new HttpErrorResponse({ status: 500, statusText: 'Server Error', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.internal_server');

      interceptor.intercept({ url, method: 'POST' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: () => undefined,
      });

      expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.internal_server');
    });
  });

  // I-03: the issuance submit shows its own business-aware failure dialog
  // (CredentialIssuanceService) -- a generic one on top would hide the reason.
  describe('issuance submit endpoint', () => {
    const url = `https://sandbox.eudistack.net/issuer${API_PATH.PROCEDURES}`;

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('should rethrow a failed POST without a dialog', () => {
      const httpErrorResponse = new HttpErrorResponse({ status: 403, statusText: 'Forbidden', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ url, method: 'POST' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(403);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    // EUD-376: the attestation list shows the message of the query API above the table, with its retry.
    it('should rethrow a failed GET of the issuance list without a dialog, logging only status and type', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const httpErrorResponse = new HttpErrorResponse({
        status: 500,
        statusText: 'Server Error',
        url,
        error: { type: 'internal_error', detail: 'María García López' },
      });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ url, method: 'GET' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(500);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledWith('Handled silently (query API):', 500, 'internal_error');
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain('María');
    });

    it('should rethrow a failed search without a dialog, never logging its body', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const searchUrl = `${url}/search`;
      const httpErrorResponse = new HttpErrorResponse({ status: 429, statusText: 'Too Many Requests', url: searchUrl, error: { type: 'rate_limited' } });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor
        .intercept({ url: searchUrl, method: 'POST', body: { subject: 'garcia' } } as HttpRequest<any>, httpHandler)
        .subscribe({ next: () => fail('expected an error, not a response'), error: (err: HttpErrorResponse) => (seen = err) });

      expect(seen?.status).toBe(429);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
      expect(consoleError).toHaveBeenCalledWith('Handled silently (query API):', 429, 'rate_limited');
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain('garcia');
    });

    // EUD-376: the detail panel shows the message of its read and of withdraw and archive itself, and the
    // confirmation dialog is closed before it (design EUD-303 AD-4, AD-5).
    it.each(['GET', 'PATCH'])('should rethrow a failed %s of one process without a dialog', method => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const detailUrl = `${url}/3f2b8c1e-0a52-4d0e-9b7a-0a1b2c3d4e5f`;
      const httpErrorResponse = new HttpErrorResponse({ status: 403, statusText: 'Forbidden', url: detailUrl, error: { type: 'insufficient_permission' } });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ url: detailUrl, method } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(403);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    it('should still show the dialog for another call under a process, such as a credential offer of it', () => {
      const offerUrl = `${url}/3f2b8c1e-0a52-4d0e-9b7a-0a1b2c3d4e5f/offer`;
      const httpErrorResponse = new HttpErrorResponse({ status: 500, statusText: 'Server Error', url: offerUrl });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.internal_server');

      interceptor.intercept({ url: offerUrl, method: 'GET' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: () => undefined,
      });

      expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.internal_server');
    });
  });

  // EUD-371: the revocation dialog shows its own message for every problem type of the API, so a generic
  // dialog on top would put two windows in front of the operator.
  describe('revocation endpoint', () => {
    const issuanceId = '3f2b8c1e-0a52-4d0e-9b7a-0a1b2c3d4e5f';
    const revocationUrl = `https://sandbox.eudistack.net/issuer${API_PATH.PROCEDURES}/${issuanceId}/revocation`;

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([400, 401, 403, 404, 409, 429, 500, 503])('should rethrow a failed POST with status %s without a dialog', (status: number) => {
      const httpErrorResponse = new HttpErrorResponse({ status, url: revocationUrl });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ url: revocationUrl, method: 'POST' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen?.status).toBe(status);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    it('should recognise the route by a relative URL', () => {
      const relativeUrl = `${API_PATH.PROCEDURES}/${issuanceId}/revocation`;
      httpHandler.handle.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 409 })));

      interceptor.intercept({ url: relativeUrl, method: 'POST' } as HttpRequest<any>, httpHandler).subscribe({ error: () => undefined });

      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    it.each([
      ['a GET of the same path', `${revocationUrl}`, 'GET'],
      ['the detail of the issuance', `https://sandbox.eudistack.net/issuer${API_PATH.PROCEDURES}/${issuanceId}`, 'POST'],
      ['a deeper path ending in revocation', `${revocationUrl}/extra`, 'POST'],
      ['another action of the issuance', `https://sandbox.eudistack.net/issuer${API_PATH.PROCEDURES}/${issuanceId}/archive`, 'POST'],
    ])('should still show the dialog for %s', (_label: string, url: string, method: string) => {
      httpHandler.handle.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500, url })));
      translateServiceSpy.instant.mockReturnValue('error.internal_server');

      interceptor.intercept({ url, method } as HttpRequest<any>, httpHandler).subscribe({ error: () => undefined });

      expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.internal_server');
    });
  });

  // The credential offer refresh screen renders its own outcome (generic error or a
  // functional one such as credential_offer_gone), so no
  // global dialog may cover it.
  describe('credential offer refresh endpoint', () => {
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it.each([
      ['an absolute path', `${API_PATH.CREDENTIAL_OFFER_REFRESH}/abc-123`, 'credential_offer_gone'],
      ['a fully qualified URL', `https://kpmg.eudistack.net/issuer${API_PATH.CREDENTIAL_OFFER_REFRESH}/abc-123`, 'credential_offer_gone'],
      ['an unknown problem type', `${API_PATH.CREDENTIAL_OFFER_REFRESH}/abc-123`, 'about:blank'],
    ])('should rethrow the original error without a dialog for %s', (_label, url, type) => {
      const problem = { type, status: 410 };
      const httpErrorResponse = new HttpErrorResponse({ status: 410, statusText: 'Gone', url, error: problem });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));

      let seen: HttpErrorResponse | undefined;
      interceptor.intercept({ ...httpRequest, url, method: 'POST' } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: (err: HttpErrorResponse) => (seen = err),
      });

      expect(seen).toBe(httpErrorResponse);
      expect(seen?.error).toEqual(problem);
      expect(dialogServiceSpy.openErrorInfoDialog).not.toHaveBeenCalled();
    });

    it('should still show the dialog for a 410 on an unrelated path', () => {
      const url = '/issuer/api/v1/organizations';
      const httpErrorResponse = new HttpErrorResponse({ status: 410, statusText: 'Gone', url });
      httpHandler.handle.mockReturnValue(throwError(() => httpErrorResponse));
      translateServiceSpy.instant.mockReturnValue('error.unknown_error');

      interceptor.intercept({ ...httpRequest, url } as HttpRequest<any>, httpHandler).subscribe({
        next: () => fail('expected an error, not a response'),
        error: () => undefined,
      });

      expect(dialogServiceSpy.openErrorInfoDialog).toHaveBeenCalledWith(DialogComponent, 'error.unknown_error');
    });
  });
});
