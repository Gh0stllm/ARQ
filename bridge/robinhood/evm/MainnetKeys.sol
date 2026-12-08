// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;
// Derived from the four enrolled public keys in the ARQ mainnet genesis and Category 5 roster.
library MainnetKeys {
    function mlKey(uint8 seat,bool category5) internal pure returns(bytes32){
        if(seat==0)return category5?bytes32(0x409422018bc84447e2632805251d50da60507570dc6331097d9ec3fa7ce0d748):bytes32(0x2349b0767ed26e57aba5a0892c211b0c8c5402ebbdb7c5a339e3b2bb19c9101c);
        if(seat==1)return category5?bytes32(0xe498b500ce43658ebe1eb327cb6fce71143558f2543e04de4fa432753f221fe3):bytes32(0x59fa43a65014f377b99c70a595d8769aefbb83fa3fec95a52e2019a256df17b9);
        if(seat==2)return category5?bytes32(0x1a85debf7304324f4e0b27ca201fc9999e7b24e65065921f40cb8ee97c92fb0c):bytes32(0x405eb97302d14cf13d539e15e77e6e1a781c82be8a6a916155f2f3999b8d835a);
        if(seat==3)return category5?bytes32(0x40fa3c1a1fbc3255a5f5aac35e55d27ea037b778f0399217d9b86d995d6939fc):bytes32(0x8148ca98d8d2df468a74ea9d3e65e23197ab0c1c2c4e392e799454a4b317e5fc);
        revert();
    }
    function slhKey(uint8 seat) internal pure returns(bytes32,bytes32){
        if(seat==0)return (0x3f7b705c27cb83153c6609c6c589d3d753ff3cd5ebaa24bfb58dece7889ceee9,0x1c360fa47f411abcc50d0e2c26b45edb55e1022f936bda0b14720058f5fcd041);
        if(seat==1)return (0xb2e94a1c79dc019f0bbc2089d5ea396cac3c7c343eb4eb4e42ca662b69c292ee,0xbc76d56cfaca5c1d54f0249552f9d3b6ba683564f76443b3204b8bb3a437ddb1);
        if(seat==2)return (0x173b775158d2c9534b64d967b66c189ce271fc04972ff32d8965a927f5000ac9,0x76b4a11b84e10574ffe4af77b1832784533402f63cd7d051b648aa65a165a810);
        if(seat==3)return (0x041610b7d1c299167836702d61f2c53c76d1c30d08302224ee3af9c2b7bb9151,0xc45451556791ced34c66ca0d01490527d60297996695121263d69270cb8a484a);
        revert();
    }
}
