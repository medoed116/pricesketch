/** Проверка устойчивости на независимых хронологических блоках.
 * Никаких предположений о распределении прибыли или гарантированной доходности.
 */
export interface ResearchBlock {
  readonly id: string;
  readonly startIndex: number;
  readonly endIndexExclusive: number;
  readonly tradeCount: number;
  readonly netPnl: number;
}
export interface StabilityAudit {
  readonly blockCount: number;
  readonly totalTrades: number;
  readonly totalNetPnl: number;
  readonly positiveBlocks: number;
  readonly negativeBlocks: number;
  readonly positiveBlockFraction: number | null;
  readonly worstBlockNetPnl: number | null;
}
export function auditOutOfSampleStability(blocks: readonly ResearchBlock[]): StabilityAudit {
  let prevEnd=-Infinity,totalTrades=0,totalNetPnl=0,positiveBlocks=0,negativeBlocks=0;
  const ids=new Set<string>();
  for(const b of blocks){
    if(!b.id || ids.has(b.id) || !Number.isSafeInteger(b.startIndex)
      || !Number.isSafeInteger(b.endIndexExclusive) || b.endIndexExclusive<=b.startIndex
      || b.startIndex<prevEnd || !Number.isSafeInteger(b.tradeCount) || b.tradeCount<0
      || !Number.isFinite(b.netPnl) || (b.tradeCount===0 && b.netPnl!==0))
      throw new RangeError('Некорректный или пересекающийся блок');
    ids.add(b.id);prevEnd=b.endIndexExclusive;
    totalTrades+=b.tradeCount;totalNetPnl+=b.netPnl;
    if(b.tradeCount>0 && b.netPnl>0) positiveBlocks++;
    if(b.tradeCount>0 && b.netPnl<0) negativeBlocks++;
  }
  const traded=blocks.filter(b=>b.tradeCount>0);
  return {blockCount:blocks.length,totalTrades,totalNetPnl,positiveBlocks,negativeBlocks,
    positiveBlockFraction:traded.length?positiveBlocks/traded.length:null,
    worstBlockNetPnl:traded.length?Math.min(...traded.map(b=>b.netPnl)):null};
}
