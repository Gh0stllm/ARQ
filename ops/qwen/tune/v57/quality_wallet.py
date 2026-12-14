from check_wallet import HERE, checks
from v57.regular_wallet import selected
from balances import dataset, samples
from quality import main


if __name__=='__main__':
    main(HERE,checks,dataset,samples,selected)
