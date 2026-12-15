/** Якорь в текущих координатах графика: никаких clamps к краям viewport. */
export function anchoredLabel(x:number,y:number,width:number,height:number,dx=3,dy=-3){
 if(![x,y,width,height,dx,dy].every(Number.isFinite)||x<0||x>width||y<0||y>height)return undefined;
 return {x:x+dx,y:y+dy};
}
