import { Subject } from 'rxjs';
import { Loader } from './loader';

describe('Loader', () => {
  it('ignores a slow response that a newer request replaced', () => {
    const responses = [new Subject<string>(), new Subject<string>()];
    let call = 0;
    const loader = new Loader(() => responses[call++]);
    loader.reload();
    loader.reload();
    responses[1].next('new');
    responses[0].next('old');
    expect(loader.data()).toBe('new');
  });

  it('keeps the previous data visible when a refresh fails', () => {
    const responses = [new Subject<string>(), new Subject<string>()];
    let call = 0;
    const loader = new Loader(() => responses[call++]);
    loader.reload();
    responses[0].next('data');
    loader.reload();
    responses[1].error(new Error('x'));
    expect(loader.data()).toBe('data');
    expect(loader.error()).not.toBeNull();
  });
});
