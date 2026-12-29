/** Drawn front of the server. Only the power light carries state. */
export function ServerFront({ model, powered }: { model: string; powered: boolean }) {
  const units = model.includes('S4') ? 4 : model.includes('N2') ? 2 : 1;
  const columns = units === 1 ? 4 : units === 2 ? 8 : 4;
  const rows = units === 4 ? 3 : 1;
  const height = 34 + units * 44;
  const bayWidth = 500 / columns;
  const bayHeight = (height - 32) / rows;
  return (
    <svg className="lesson-h-server-front" viewBox={`0 0 640 ${height}`} role="img" aria-label={`Mặt trước ${model}, đèn nguồn ${powered ? 'sáng' : 'tắt'}`}>
      <rect x="1" y="1" width="638" height={height - 2} rx="6" fill="#2b3a43" stroke="#17232a" strokeWidth="2" />
      {[14, 626].map((x) => <rect key={x} x={x - 8} y="8" width="16" height={height - 16} rx="3" fill="#3c4e59" />)}
      {Array.from({ length: rows * columns }, (_, index) => {
        const x = 32 + (index % columns) * bayWidth;
        const y = 16 + Math.floor(index / columns) * bayHeight;
        return (
          <g key={index}>
            <rect x={x + 3} y={y + 3} width={bayWidth - 6} height={bayHeight - 6} rx="3" fill="#465a66" stroke="#1c2930" />
            <rect x={x + 10} y={y + bayHeight / 2 - 3} width={bayWidth - 38} height="6" rx="3" fill="#2f404a" />
            <circle cx={x + bayWidth - 16} cy={y + bayHeight / 2} r="3.5" fill={powered ? '#5fd08f' : '#26343c'} />
          </g>
        );
      })}
      <g>
        <text x="546" y="32" fill="#b9cbd4" fontSize="13" fontFamily="monospace">{model.split(' ')[1]}</text>
        <circle cx="556" cy={height - 24} r="8" fill="none" stroke="#8ea4af" strokeWidth="2" />
        <circle cx="556" cy={height - 24} r="4" fill={powered ? '#5fd08f' : '#26343c'} />
      </g>
    </svg>
  );
}
