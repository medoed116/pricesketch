// Визуальный пример допустимой геометрии; не отдельный вычислитель сигналов.
export function pinGeometryExample(nose: number, tail: number, zone: number) {
    if (![nose, tail, zone].every(Number.isFinite) || nose < 100 || tail < 0 || tail >= 50 || zone <= 0 || zone >= 50) return null;
    const short = Math.min(tail, zone / 2);
    const body = Math.min(zone - short, (100 - short) / (1 + nose / 100));
    if (!(body > 0)) return null;
    return { short, body, long: 100 - short - body };
}
export function mountPinGeometry(root: HTMLElement, fields: { nose: HTMLInputElement; tail: HTMLInputElement; zone: HTMLInputElement }): () => void {
    const panel = document.createElement('section');
    panel.className = 'pin-geometry';
    const heading = document.createElement('strong');
    heading.textContent = 'Геометрия Pin Bar';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 300 200');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Пример допустимого бычьего пин-бара');
    const element = (name: string, attributes: Record<string, string>) => {
        const node = document.createElementNS('http://www.w3.org/2000/svg', name);
        for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
        svg.append(node);
        return node;
    };
    const band = element('rect', { x: '10', y: '10', width: '280', fill: '#61cfaa', opacity: '.12' });
    const boundary = element('line', { x1: '10', x2: '290', stroke: '#61cfaa', 'stroke-dasharray': '4 3' });
    const wick = element('line', { x1: '96', x2: '96', y1: '10', y2: '190', stroke: '#61cfaa', 'stroke-width': '2' });
    const body = element('rect', { x: '78', width: '36', fill: '#61cfaa' });
    const names = ['Хвост', 'Тело', 'Нос'];
    const colors = ['#d9c47d', '#61cfaa', '#8ab4ff'];
    const labels = names.map((name, i) => {
        const t = element('text', { x: '138', y: String(34 + i * 54), fill: colors[i], 'font-size': '14' });
        t.textContent = name;
        return t;
    });
    const pointers = names.map((_, i) => element('line', { x1: '116', x2: '132', y2: String(30 + i * 54), stroke: colors[i], 'stroke-width': '1' }));
    const note = document.createElement('p');
    note.textContent = 'Пример допустимой формы, не точный шаблон. Медвежий вариант зеркальный.';
    panel.append(heading, svg, note);
    root.prepend(panel);
    const specs = [
        { key: 'nose', min: 100, max: 600, step: 25, description: 'Длинная тень не менее указанного размера тела.' },
        { key: 'tail', min: 0, max: 49, step: 1, description: 'Короткая тень не более указанной доли всей свечи.' },
        { key: 'zone', min: 1, max: 49, step: 1, description: 'Всё тело внутри указанной зоны от края свечи.' },
    ] as const;
    const sliders = specs.map(spec => {
        const field = fields[spec.key];
        const row = field.parentElement!;
        const slider = document.createElement('input');
        slider.type = 'range';
        slider.dataset.pinRange = spec.key;
        slider.min = String(spec.min);
        slider.max = String(spec.max);
        slider.step = String(spec.step);
        slider.setAttribute('aria-label', row.textContent?.trim() ?? spec.key);
        const description = document.createElement('p');
        description.textContent = spec.description;
        const control = document.createElement('div');
        control.className = 'pin-geometry-control';
        control.append(row, slider, description);
        panel.append(control);
        slider.addEventListener('input', () => {
            field.value = slider.value;
            field.dispatchEvent(new Event('input', { bubbles: true }));
        });
        field.addEventListener('input', () => refresh());
        return { spec, slider, field };
    });
    function refresh() {
        for (const { spec, slider, field } of sliders) {
            const value = field.valueAsNumber;
            // Не округляем и не ограничиваем сохранённое значение при открытии.
            slider.max = String(Math.max(spec.max, Number.isFinite(value) ? Math.ceil(value) : spec.max));
            slider.value = Number.isFinite(value) ? String(value) : String(spec.min);
        }
        const zone = fields.zone.valueAsNumber;
        const example = pinGeometryExample(fields.nose.valueAsNumber, fields.tail.valueAsNumber, zone);
        svg.style.display = example ? '' : 'none';
        note.textContent = example ? 'Пример допустимой формы, не точный шаблон. Медвежий вариант зеркальный.' : 'Введите допустимые пороги: нос ≥ 100%, хвост 0–<50%, зона тела >0–<50%.';
        if (!example) return;
        const { short, body: size, long } = example;
        const y = (percent: number) => String(10 + percent * 1.8);
        band.setAttribute('height', String(zone * 1.8));
        boundary.setAttribute('y1', y(zone));
        boundary.setAttribute('y2', y(zone));
        wick.setAttribute('y2', y(100));
        body.setAttribute('y', y(short));
        body.setAttribute('height', String(size * 1.8));
        [short, size, long].forEach((v, i) => {
            labels[i].textContent = names[i] + ' ' + Number(v.toFixed(2)).toLocaleString('ru-RU') + '%';
            pointers[i].setAttribute('y1', y(i === 0 ? short / 2 : i === 1 ? short + size / 2 : short + size + long / 2));
        });
    }
    refresh();
    return refresh;
}
