"""Local review only. Staging proofs have separate validators."""
from check_wallet import HERE,checks
from balances import dataset,samples
from quality import main

if __name__=='__main__':
    main(HERE,checks,dataset,samples)
