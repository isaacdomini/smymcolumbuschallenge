import{r as n,j as t}from"./index-zoip7IpZ.js";const h=()=>{const[a,e]=n.useState([]);return n.useEffect(()=>{const s=Array.from({length:50}).map((c,o)=>{const i=Math.random()*100,r=5+Math.random()*10,l=Math.random()*5,m=.3+Math.random()*.5,f=.5+Math.random()*1;return t.jsx("div",{className:"fixed top-0 text-white pointer-events-none z-50 select-none animate-snowfall",style:{left:`${i}vw`,fontSize:`${f}rem`,opacity:m,animationDuration:`${r}s`,animationDelay:`-${l}s`},children:"❄"},o)});e(s)},[]),t.jsxs(t.Fragment,{children:[t.jsx("style",{children:`
          @keyframes snowfall {
            0% {
              transform: translateY(-10vh) translateX(-20px) rotate(0deg);
            }
            100% {
              transform: translateY(110vh) translateX(20px) rotate(360deg);
            }
          }
          .animate-snowfall {
            animation-name: snowfall;
            animation-timing-function: linear;
            animation-iteration-count: infinite;
          }
        `}),t.jsx("div",{className:"fixed inset-0 pointer-events-none z-50 overflow-hidden",children:a})]})};export{h as default};
