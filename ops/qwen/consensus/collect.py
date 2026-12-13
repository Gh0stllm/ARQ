"""Join overlapping output from the read-only observer without hiding timing gaps."""
import json,sys
from pathlib import Path

def merge(paths):
    by_height={}
    for f in paths:
        for line in Path(f).read_text().splitlines():
            row=json.loads(line)
            # The archive packer may later change the inode times of individual
            # replicas. Compare immutable proposal, publication and certificate facts only.
            row.pop('committed',None)
            k=(row['height'],row['event'])
            if k in by_height and row!=by_height[k]:
                raise ValueError('inconsistent overlapping observations')
            by_height[k]=row
    heights=sorted({h for h,_ in by_height})
    for h in range(heights[0],heights[-1]+1):
        event=by_height[h,'block']
        timing=by_height[h,'timing']
        yield dict(height=h,root=event['root'],archive=event['archive'],votes=event['votes'],
                   proposed=timing['proposed'],interval=event['interval'],published=event['published'],
                   gap=event['gap'],transactions=timing['transactions'])
if __name__=='__main__':
    for row in merge(sys.argv[1:]):
        print(json.dumps(row,separators=(',',':')))
