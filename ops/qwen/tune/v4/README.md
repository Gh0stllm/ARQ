# Fourth candidate · isolated retraining

The third adapter answered the Guard probes but confused a native ARQ address with a 20-byte EVM address. One withdrawal answer identified the tokens without explaining the release. These are material failures for wallet users.

This run starts from the original image again. [Corrections](corrections.txt) replace five address examples and add varied questions on signing, backups, deposits, redemptions and general knowledge. The training set contains 581 examples, with four epochs at peak learning rate 0.00028.

Use [train_refined.py](train_refined.py) instead of the previous trainer with the same four paths. The [shared comparison](../v3/holdout.txt) is now a regression set because its earlier results are known. [Unseen questions](unseen.txt) are separate for this pass. Read the answers as well as the automated counts. A correct word in a reversed instruction is still a failure.

The production model remains at release 2. Neither trial changes the public model, signer or chain.
