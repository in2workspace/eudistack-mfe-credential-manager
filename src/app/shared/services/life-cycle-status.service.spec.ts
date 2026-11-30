import { LifeCycleStatusService } from './life-cycle-status.service';
import { STATUSES_WITH_DEFINED_CLASS } from 'src/app/core/models/entity/lear-credential-management';
import { ISSUANCE_LIFE_CYCLE_STATUSES } from 'src/app/core/models/dto/issuance-query.dto';

describe('StatusService', () => {
  let service: LifeCycleStatusService;

  beforeEach(() => {
    service = new LifeCycleStatusService();
  });

  describe('mapStatusToClass', () => {
    it('should return "status-default" for statuses not in STATUSES_WITH_DEFINED_CLASS', () => {
      const result = service.mapStatusToClass('UNKNOWN');
      expect(result).toBe('status-default');
    });

    it('should return the correct class for each defined status', () => {
      for (const status of STATUSES_WITH_DEFINED_CLASS) {
        const expected = `status-${status.toLowerCase().replace(/_/g, '-')}`;
        expect(service.mapStatusToClass(status)).toBe(expected);
      }
    });

    it('should convert underscores to hyphens for custom statuses when included', () => {
      (service as any).statusesWithDefinedClass = ['PEND_DOWNLOAD'];
      const result = service.mapStatusToClass('PEND_DOWNLOAD');
      expect(result).toBe('status-pend-download');
    });
  });

  describe('getStatusIcon', () => {
    it.each(ISSUANCE_LIFE_CYCLE_STATUSES)('has an icon of its own for %s', status => {
      expect(service.getStatusIcon(status)).not.toBe('help_outline');
    });

    it('falls back to a neutral icon for a state it does not know', () => {
      expect(service.getStatusIcon('UNKNOWN')).toBe('help_outline');
    });
  });

  describe('getStatusLabelKey', () => {
    it.each(ISSUANCE_LIFE_CYCLE_STATUSES)('has a text key for %s', status => {
      expect(service.getStatusLabelKey(status)).toBe(`credentialManagement.statusLabel.${status}`);
    });

    it('falls back to a neutral text for a state it does not know', () => {
      expect(service.getStatusLabelKey('PEND_SIGNATURE')).toBe('credentialManagement.statusLabel.unknown');
    });
  });
});
