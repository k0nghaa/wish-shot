// 가짜 데이터로 채운 예시입니다. 실제 콘텐츠는 같은 모양으로 creators.js에 두고, creators.js는 커밋하지 않습니다.
// 처음 실행할 때: cp creators.example.js creators.js
// - id는 이벤트 creator 값입니다. 한 번 쓴 id는 다시 쓰지 않고, 실험 중에는 크리에이터를 빼거나 더하지 않습니다.
// - title은 위시리스트를 나타내는 한 줄, subtitle은 그 아래 설명, moreTitle은 나머지 위시(2열) 위의 제목입니다.
// - 크리에이터마다 위시 8개. 첫 번째는 첫 화면의 대표 위시, 나머지 7개는 특징 카드 아래 2열로 보입니다.
// - image는 public 기준 경로입니다. 사진은 세로 3:4 칸에 위쪽 기준으로 잘려 보입니다(캡처 화면의 위쪽).
// - 위시 아래에는 'brand | name'으로 보입니다. 가격은 보여 주지 않습니다.
// - title, subtitle, reason의 \n은 줄바꿈이 됩니다.
window.TL_CREATORS = [
  {
    id: 1,
    title: '고민만 1년째.',
    subtitle: '장바구니에 넣었다 뺐다 한 물건들',
    moreTitle: '고민만 하고 있는 다른 위시',
    wishes: [
      { image: 'images/example/wish-01.png', reason: '세 번 장바구니에 넣었다 뺀\n거실 조명', brand: '예시상점', name: '거실 무드등' },
      { image: 'images/example/wish-02.png', reason: '이사하면 깔려고\n미뤄 둔 러그', brand: '예시상점', name: '원형 러그' },
      { image: 'images/example/wish-03.png', reason: '무거울까 봐\n1년째 고민한 냄비', brand: '예시주방', name: '주물 냄비' },
      { image: 'images/example/wish-04.png', reason: '친구 집에서 보고\n캡처한 시계', brand: '예시공방', name: '우드 벽시계' },
      { image: 'images/example/wish-05.png', reason: '침대 옆에 딱 맞는\n높이의 스툴', brand: '예시공방', name: '원목 스툴' },
      { image: 'images/example/wish-07.png', reason: '꽃 한 송이만 꽂아도\n예쁜 화병', brand: '예시유리', name: '유리 화병' },
      { image: 'images/example/wish-09.png', reason: '손에 착 감기는\n두꺼운 머그', brand: '예시주방', name: '도자기 머그' },
      { image: 'images/example/wish-06.png', reason: '아침을 먹게 될 것 같은\n토스터', brand: '예시가전', name: '레트로 토스터' },
    ],
  },
  {
    id: 2,
    title: '신혼집 꾸미는 중.',
    subtitle: '둘이 같이 고른 장바구니',
    moreTitle: '같이 고른 다른 위시',
    wishes: [
      { image: 'images/example/wish-06.png', reason: '아침을 먹게 될 것 같은\n토스터', brand: '예시가전', name: '레트로 토스터' },
      { image: 'images/example/wish-07.png', reason: '꽃 한 송이만 꽂아도\n예쁜 화병', brand: '예시유리', name: '유리 화병' },
      { image: 'images/example/wish-08.png', reason: '작업할 때 틀어 두고 싶은\n스피커', brand: '예시가전', name: '블루투스 스피커' },
      { image: 'images/example/wish-09.png', reason: '손에 착 감기는\n두꺼운 머그', brand: '예시주방', name: '도자기 머그' },
      { image: 'images/example/wish-10.png', reason: '둘 곳이 없어서\n못 산 거울', brand: '예시공방', name: '아치 전신거울' },
      { image: 'images/example/wish-01.png', reason: '세 번 장바구니에 넣었다 뺀\n거실 조명', brand: '예시상점', name: '거실 무드등' },
      { image: 'images/example/wish-02.png', reason: '이사하면 깔려고\n미뤄 둔 러그', brand: '예시상점', name: '원형 러그' },
      { image: 'images/example/wish-03.png', reason: '무거울까 봐\n1년째 고민한 냄비', brand: '예시주방', name: '주물 냄비' },
    ],
  },
];
