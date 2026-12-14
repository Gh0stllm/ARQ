"""Check metadata from the protected local Qwen monitor, never an RPC response."""
SUCCESSOR = "8b8869ce64a50d2d51ff0bd54f63f9d1976880bcbb734e1368d42f597b4320c6"


def healthy(guard):
    block = guard['block']
    if block.get('height') != guard.get('height') or type(guard.get('height')) is not int:
        return False
    if block.get('validator_count') == 4:
        return (block['votes']==4 and block.get('signers') == [0,1,2,3]
                and block.get('roster') == "f14c83a67cc1c6a7551c5b07cb1b232deb33531e1de52c23522112054b48241a")
    seats=block.get('signers')
    return (block.get('validator_count') == 12 and block.get('roster') == SUCCESSOR
            and type(block['votes']) is int and 8 <= block['votes'] <= 12
            and type(seats) is list and 8 <= len(seats) <= 12
            and all(type(i) is int and 0 <= i < 12 for i in seats)
            and sorted(set(seats)) == seats)
