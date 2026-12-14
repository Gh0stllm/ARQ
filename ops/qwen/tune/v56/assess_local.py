"""Local review only. This command cannot approve a staging or mainnet deployment."""
from check_mixed import HERE, checks
from mixed import dataset, mix
from quality import main

if __name__=='__main__':
    main(HERE,checks,dataset,mix)
