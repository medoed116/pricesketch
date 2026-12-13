import type { MoexCandle } from '../data/moex';
export interface ElderHtfTicket {
    readonly key: string;
    readonly version: number | undefined;
}
interface Entry {
    ticket: ElderHtfTicket;
    candles?: readonly MoexCandle[];
    receivedAt?: number;
}
/** Кеш только подтверждённых загрузок. Pending/error никогда не возвращают last-known. */
export class ElderHtfCache {
    private version: number | undefined;
    private entries = new Map<string, Entry>();
    constructor(private readonly changed: (key?:string) => void = () => { }) { }
    setVersion(version: number | undefined): void {
        if (version === this.version)
            return;
        this.version = version;
        this.entries.clear();
        this.changed();
    }
    invalidateAll(): void { this.entries.clear(); this.changed(); }
    begin(key: string): ElderHtfTicket {
        const ticket = Object.freeze({ key, version: this.version });
        this.entries.set(key, { ticket });
        this.changed(key);
        return ticket;
    }
    current(ticket: ElderHtfTicket): boolean { return this.entries.get(ticket.key)?.ticket === ticket && ticket.version === this.version; }
    fail(ticket: ElderHtfTicket): void { if (this.current(ticket)) {
        this.entries.delete(ticket.key);
        this.changed(ticket.key);
    } }
    complete(ticket: ElderHtfTicket, version: number, candles: readonly MoexCandle[], receivedAt: number): boolean {
        if (!this.current(ticket))
            return false;
        if (version !== ticket.version || !Number.isFinite(receivedAt)) {
            this.fail(ticket);
            return false;
        }
        this.entries.set(ticket.key, { ticket, candles, receivedAt });
        this.changed(ticket.key);
        return true;
    }
    read(key: string, version: number | undefined): {
        candles: readonly MoexCandle[];
        receivedAt: number;
    } | undefined {
        const entry = this.entries.get(key);
        if (version === undefined || version !== this.version || !entry?.candles)
            return;
        return { candles: entry.candles, receivedAt: entry.receivedAt! };
    }
}
