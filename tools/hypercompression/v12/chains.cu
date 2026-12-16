// Compile with nvcc -O3 -arch=native -std=c++17 chains.cu -o chains
#ifndef CPU_ONLY
#include <cuda_runtime.h>
#else
#define __host__
#define __device__
#endif
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <chrono>
#include <algorithm>
using U=unsigned long long;
#define CHECK(x) do{auto err=(x);if(err!=cudaSuccess){fprintf(stderr,"%s\n",cudaGetErrorString(err));exit(2);}}while(0)
struct Record { U a[25],expected[4]; unsigned first,right,end; };
__host__ __device__ inline U rot(U x,int b){return (x<<b)|(x>>(64-b));}
__host__ __device__ inline void perm(U* a){
 const U rc[]={1,0x8082,0x800000000000808aULL,0x8000000080008000ULL,0x808b,0x80000001,0x8000000080008081ULL,0x8000000000008009ULL,0x8a,0x88,0x80008009,0x8000000a,0x8000808b,0x800000000000008bULL,0x8000000000008089ULL,0x8000000000008003ULL,0x8000000000008002ULL,0x8000000000000080ULL,0x800a,0x800000008000000aULL,0x8000000080008081ULL,0x8000000000008080ULL,0x80000001,0x8000000080008008ULL};
 const int pi[]={10,7,11,17,18,3,5,16,8,21,24,4,15,23,19,13,12,2,20,14,22,9,6,1};
 const int rho[]={1,3,6,10,15,21,28,36,45,55,2,14,27,41,56,8,25,43,62,18,39,61,20,44};
 for(int r=0;r<24;r++){
 U c[5];
 #pragma unroll
 for(int i=0;i<5;i++) c[i]=a[i]^a[i+5]^a[i+10]^a[i+15]^a[i+20];
 #pragma unroll
 for(int i=0;i<25;i++) a[i]^=c[(i+4)%5]^rot(c[(i+1)%5],1);
 U x=a[1];
 #pragma unroll
 for(int j=0;j<24;j++){U y=a[pi[j]];a[pi[j]]=rot(x,rho[j]);x=y;}
 #pragma unroll
 for(int j=0;j<25;j+=5){
 #pragma unroll
 for(int i=0;i<5;i++) c[i]=a[j+i];
 #pragma unroll
 for(int i=0;i<5;i++) a[j+i]=c[i]^((~c[(i+1)%5])&c[(i+2)%5]);
 }
 a[0]^=rc[r];
 }
}
__host__ __device__ void chain(const Record* in,U* out,int k){
 U prev[4]={};
 for(;;k++){
 U a[25];
 #pragma unroll
 for(int i=0;i<25;i++)a[i]=in[k].a[i];
 if(!in[k].first){
 #pragma unroll
 for(int j=0;j<4;j++){if(in[k].right)a[12+j]=prev[j];else a[8+j]=prev[j];}
 }
 perm(a);
 #pragma unroll
 for(int i=0;i<4;i++)out[4*k+i]=prev[i]=a[i];
 if(in[k].end)break;
 }
}
#ifndef CPU_ONLY
__global__ void run(const Record* in,U* out,const int* starts,int n){
 int t=threadIdx.x+blockIdx.x*blockDim.x;
 if(t<n)chain(in,out,starts[t]);
}
#endif
int main(){
 std::vector<Record> rec;
 std::vector<int> start;
 unsigned char buf[235];
 bool next=true;
 while(fread(buf,1,235,stdin)==235){
 Record r{};memcpy(r.a,buf,200);memcpy(r.expected,buf+203,32);
 r.first=buf[200];r.right=buf[201];r.end=buf[202];
 if(r.first!=next||r.right>1||r.end>1)return 1;
 if(next)start.push_back(rec.size());
 next=r.end;rec.push_back(r);
 }
 if(!next||rec.size()!=34742)return 1;
 std::vector<U> out(rec.size()*4);
 auto check=[&](){for(int i=0;i<(int)rec.size();i++)if(memcmp(&out[4*i],rec[i].expected,32))exit(3);};
 auto a=std::chrono::steady_clock::now();
 for(int s:start)chain(rec.data(),out.data(),s);
 double cpu=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-a).count();
 check();printf("CPU single thread %.4f ms, %zu chains, %zu verified outputs\n",cpu,start.size(),rec.size());
#ifndef CPU_ONLY
 Record* d;U* o;int* st;
 size_t n=rec.size()*sizeof(Record),m=start.size()*sizeof(int),p=out.size()*sizeof(U);
 CHECK(cudaMalloc(&d,n));CHECK(cudaMalloc(&o,p));CHECK(cudaMalloc(&st,m));
 auto once=[&](){CHECK(cudaMemcpy(d,rec.data(),n,cudaMemcpyHostToDevice));CHECK(cudaMemcpy(st,start.data(),m,cudaMemcpyHostToDevice));
 run<<<(start.size()+127)/128,128>>>(d,o,st,start.size());CHECK(cudaGetLastError());CHECK(cudaMemcpy(out.data(),o,p,cudaMemcpyDeviceToHost));};
 once();check();
 a=std::chrono::steady_clock::now();for(int i=0;i<20;i++)once();
 double wall=std::chrono::duration<double,std::milli>(std::chrono::steady_clock::now()-a).count()/20;check();
 cudaEvent_t b,e;CHECK(cudaEventCreate(&b));CHECK(cudaEventCreate(&e));CHECK(cudaEventRecord(b));
 for(int i=0;i<200;i++)run<<<(start.size()+127)/128,128>>>(d,o,st,start.size());
 CHECK(cudaGetLastError());CHECK(cudaEventRecord(e));CHECK(cudaEventSynchronize(e));float ms;CHECK(cudaEventElapsedTime(&ms,b,e));
 CHECK(cudaMemcpy(out.data(),o,p,cudaMemcpyDeviceToHost));check();
 printf("GPU kernel %.6f ms, with transfers %.6f ms, verified %zu, kernel ratio %.3fx, transfer-inclusive %.3fx\n",ms/200,wall,rec.size(),cpu*200/ms,cpu/wall);
#endif
}
