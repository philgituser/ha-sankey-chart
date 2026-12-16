import type { HassEntities } from 'home-assistant-js-websocket';
import type { Chart } from '../src/chart';
import '../src/ha-sankey-chart';
import type SankeyChart from '../src/ha-sankey-chart';

const SOURCE = 'sensor.source';
const TARGET = 'sensor.target';
const EXTRA = 'sensor.extra';
const SUBTRACT = 'sensor.subtract';
const LIMIT = 'sensor.limit';
const UNRELATED = 'sensor.unrelated';
const THROTTLE = 1000;

function powerReading(entity_id: string, watts: number): HassEntities[string] {
  return {
    entity_id,
    state: String(watts),
    attributes: { unit_of_measurement: 'W' },
    last_changed: '',
    last_updated: '',
    context: { id: '', parent_id: null, user_id: null },
  };
}

describe('live Sankey updates', () => {
  let card: SankeyChart;
  let chart: Chart;

  beforeEach(async () => {
    jest.useFakeTimers({ now: 0 });
    const states: HassEntities = {
      [SOURCE]: powerReading(SOURCE, 50),
      [TARGET]: powerReading(TARGET, 200),
      [EXTRA]: powerReading(EXTRA, 10),
      [SUBTRACT]: powerReading(SUBTRACT, 5),
      [LIMIT]: powerReading(LIMIT, 200),
      [UNRELATED]: powerReading(UNRELATED, 0),
    };
    card = document.createElement('sankey-chart') as SankeyChart;
    card.hass = { states } as SankeyChart['hass'];
    card.setConfig(
      {
        type: 'custom:sankey-chart',
        throttle: THROTTLE,
        ignore_missing_entities: true,
        nodes: [
          { id: SOURCE, section: 0, type: 'entity', add_entities: [EXTRA], subtract_entities: [SUBTRACT] },
          { id: TARGET, section: 1, type: 'entity' },
        ],
        links: [{ source: SOURCE, target: TARGET, value: LIMIT }],
        sections: [{}, {}],
      },
      true,
    );
    document.body.append(card);
    await card.updateComplete;
    chart = card.shadowRoot!.querySelector<Chart>('sankey-chart-base')!;
    await chart.updateComplete;
    expect(chart.connections[0].state).toBe(55);
  });

  afterEach(() => {
    card.remove();
    jest.useRealTimers();
  });

  async function updateReading(id: string, watts: number) {
    card.hass = { ...card.hass, states: { ...card.hass.states, [id]: powerReading(id, watts) } };
    await card.updateComplete;
    await chart.updateComplete;
  }

  it('renders the last reading at the end of the throttle window using one timer', async () => {
    jest.advanceTimersByTime(100);
    await updateReading(SOURCE, 60);
    jest.advanceTimersByTime(200);
    await updateReading(SOURCE, 70);
    await updateReading(UNRELATED, 1);
    expect(jest.getTimerCount()).toBe(1);
    expect(chart.connections[0].state).toBe(55);

    jest.advanceTimersByTime(699);
    await chart.updateComplete;
    expect(chart.connections[0].state).toBe(55);

    jest.advanceTimersByTime(1);
    await chart.updateComplete;
    expect(chart.connections[0].state).toBe(75);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not schedule an update for unrelated readings', async () => {
    jest.advanceTimersByTime(100);
    await updateReading(UNRELATED, 1);
    expect(jest.getTimerCount()).toBe(0);
    expect(chart.connections[0].state).toBe(55);
  });

  it.each([
    [LIMIT, 12, 12],
    [EXTRA, 20, 65],
    [SUBTRACT, 15, 45],
  ] as const)('refreshes when %s alone changes', async (id, watts, expectedFlow) => {
    jest.advanceTimersByTime(100);
    await updateReading(id, watts);
    expect(chart.connections[0].state).toBe(55);

    jest.advanceTimersByTime(900);
    await chart.updateComplete;
    expect(chart.connections[0].state).toBe(expectedFlow);
  });

  it('clears the queued redraw when a resize updates the chart immediately', async () => {
    jest.advanceTimersByTime(100);
    await updateReading(SOURCE, 70);
    expect(jest.getTimerCount()).toBe(1);

    chart.width += 1;
    await chart.updateComplete;
    expect(chart.connections[0].state).toBe(75);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('cancels the timer while detached and displays the latest reading on reconnect', async () => {
    jest.advanceTimersByTime(100);
    await updateReading(SOURCE, 70);
    card.remove();
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(THROTTLE);
    expect(chart.connections[0].state).toBe(55);

    document.body.append(card);
    await chart.updateComplete;
    expect(chart.connections[0].state).toBe(75);
  });
});
