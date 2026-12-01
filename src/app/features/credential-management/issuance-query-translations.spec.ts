import { HttpErrorResponse } from '@angular/common/http';
import { issuanceActionSuccessKey, IssuanceOperation, toIssuanceMessage } from './helpers/issuance-query-error.helpers';

type Dictionary = { [key: string]: string | Dictionary };

const load = (language: string): Dictionary => jest.requireActual<Dictionary>(`src/assets/i18n/${language}.json`);

const flatten = (dictionary: Dictionary, prefix = ''): Record<string, string> =>
  Object.entries(dictionary).reduce<Record<string, string>>((flat, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...flat, [path]: value } : { ...flat, ...flatten(value, path) };
  }, {});

const NAMESPACES = ['credentialManagement.messages.', 'credentialManagement.listState.', 'credentialManagement.issuanceSearch.'];

const sectionKeys = (texts: Record<string, string>): string[] =>
  Object.keys(texts).filter(key => NAMESPACES.some(namespace => key.startsWith(namespace))).sort();

/** Every key the translator can give, found by asking it each code of the PRD tables. */
const translatorKeys = (): string[] => {
  const types = [
    undefined, 'invalid_token', 'authentication_required', 'authentication_error', 'rate_limited', 'internal_error',
    'unknown_identifier_type', 'invalid_request', 'already_withdrawn', 'already_archived', 'not_withdrawable',
    'not_archivable', 'insufficient_permission', 'issuance_not_found', 'tenant_mismatch', 'tenant_not_resolved',
  ];
  const operations: IssuanceOperation[] = ['list', 'search', 'detail', 'withdraw', 'archive'];
  const keys = operations.flatMap(operation =>
    types.map(type => toIssuanceMessage(operation, new HttpErrorResponse({ status: type ? 400 : 500, error: type ? { type } : null })).key)
  );
  return [...new Set([...keys, issuanceActionSuccessKey('withdraw'), issuanceActionSuccessKey('archive')])];
};

describe('attestation section translations', () => {
  const es = flatten(load('es'));

  it.each(['en', 'ca'])('has in %s the same keys as in Spanish', language => {
    expect(sectionKeys(flatten(load(language)))).toEqual(sectionKeys(es));
  });

  it.each(['es', 'en', 'ca'])('has in %s a text for every message the translator gives', language => {
    const texts = flatten(load(language));

    translatorKeys().forEach(key => expect(texts[key]).toBeTruthy());
  });

  // The PRD §5 tables and design AD-4 fix the Spanish wording.
  it.each([
    ['messages.search.unknownIdentifierType', 'No hay resultados: ninguna entrada del catálogo permite buscar por este identificador. Puedes filtrar por entrada del catálogo o por estado.'],
    ['messages.search.noMatchIdentifier', 'Ninguna atestación coincide con este identificador. Solo aparecen las de las entradas del catálogo que permiten buscar por él.'],
    ['messages.search.noMatchName', 'Ninguna atestación coincide con este nombre.'],
    ['messages.search.rateLimited', 'Has hecho muchas búsquedas seguidas. Espera un minuto y vuelve a intentarlo.'],
    ['messages.search.invalidRequest', 'No se ha podido hacer la búsqueda. Revisa lo que has escrito.'],
    // The outcome of withdraw and archive keeps the wording the section had before the query API (STG).
    ['messages.actions.withdrawn', 'La credencial ha sido retirada correctamente.'],
    ['messages.actions.archived', 'La credencial ha sido archivada correctamente.'],
    ['messages.actions.alreadyDone', 'Este proceso ya estaba retirado o archivado. El detalle se actualiza.'],
    ['messages.actions.notAllowed', 'Este proceso ya no admite esta acción. El detalle se actualiza.'],
    ['messages.actions.forbidden', 'No puedes realizar esta acción sobre este proceso.'],
    ['messages.sessionExpired', 'Tu sesión ha caducado. Vuelve a iniciar sesión.'],
    ['messages.actions.retryLater', 'No se ha podido completar ahora. Inténtalo de nuevo en unos minutos.'],
    ['messages.actions.generic', 'No se ha podido completar la acción. No se ha cambiado nada.'],
    ['messages.list.internalError', 'No se ha podido cargar el listado. Inténtalo de nuevo en unos minutos.'],
    ['messages.search.internalError', 'No se ha podido hacer la búsqueda. Inténtalo de nuevo en unos minutos.'],
    ['messages.detail.internalError', 'No se ha podido cargar el detalle. Inténtalo de nuevo en unos minutos.'],
    ['listState.none', 'Todavía no hay atestaciones emitidas.'],
    ['listState.noFilterMatches', 'No hay atestaciones con estos filtros.'],
    ['listState.noArchived', 'No hay atestaciones archivadas.'],
  ])('says in Spanish %s as the PRD does', (key, text) => {
    expect(es[`credentialManagement.${key}`]).toBe(text);
  });
});
